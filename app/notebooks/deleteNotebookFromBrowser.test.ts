import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteNotebookFromBrowser } from './deleteNotebookFromBrowser'

const fetchStub = vi.fn()

beforeEach(() => {
  fetchStub.mockReset()
  vi.stubGlobal('fetch', fetchStub)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const answering = (status: number, body?: unknown) =>
  fetchStub.mockResolvedValue(
    body === undefined
      ? new Response(null, { status })
      : new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
  )

const deleteIt = (notebookId = 'roman-aqueducts') => deleteNotebookFromBrowser(notebookId)

describe('a notebook deleted by its owner', () => {
  it('is asked for as the removal of that notebook', async () => {
    answering(204)

    await deleteIt()

    expect(fetchStub).toHaveBeenCalledWith(
      '/api/notebooks/roman-aqueducts',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('escapes the notebook id, which arrives from a record rather than from us', async () => {
    answering(204)

    await deleteIt('a notebook/../elsewhere')

    expect(fetchStub.mock.calls[0][0]).toBe('/api/notebooks/a%20notebook%2F..%2Felsewhere')
  })

  it('comes back as deleted, which is the whole of what there is to say about it', async () => {
    answering(204)

    await expect(deleteIt()).resolves.toEqual({ deleted: true })
  })

  it('is given up on rather than waited on forever, a hanging connection being no answer', async () => {
    // The deadline as the browser would fire it: the signal is already spent, and the request
    // ends on it rather than on anything the server said.
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(
      AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError')),
    )
    fetchStub.mockImplementation((_url: string, sent: { signal: AbortSignal }) =>
      Promise.reject(sent.signal.reason),
    )

    await expect(deleteIt()).resolves.toEqual({
      deleted: false,
      message: 'The notebook could not be deleted. Try again in a moment.',
    })
    expect(AbortSignal.timeout).toHaveBeenCalledWith(10_000)
  })
})

describe('a notebook that is not there to delete', () => {
  it('counts as deleted, that being the state its owner asked for', async () => {
    answering(404, { message: 'No such notebook.' })

    await expect(deleteIt()).resolves.toEqual({ deleted: true })
  })
})

describe('a notebook the server would not delete', () => {
  it('comes back with what the server said, which is worded for its reader', async () => {
    answering(503, { message: 'This notebook could not be removed from the search index.' })

    await expect(deleteIt()).resolves.toEqual({
      deleted: false,
      message: 'This notebook could not be removed from the search index.',
    })
  })

  it('is reported in words of our own when the refusal carried none', async () => {
    answering(500)

    const deletion = await deleteIt()

    expect(deletion).toMatchObject({ deleted: false, message: expect.stringMatching(/again/i) })
  })

  it('is reported the same way when the answer never arrived at all', async () => {
    fetchStub.mockRejectedValue(new Error('the connection went'))

    const deletion = await deleteIt()

    expect(deletion).toMatchObject({ deleted: false, message: expect.stringMatching(/again/i) })
  })

  it('takes no agreeable status for an answer, only the one that says it is gone', async () => {
    // A gateway or a captive portal answering `200` in its place would otherwise take the
    // notebook off the screen while the account still holds every word of it.
    answering(200, { message: 'you are behind a captive portal' })

    await expect(deleteIt()).resolves.toMatchObject({ deleted: false })
  })
})
