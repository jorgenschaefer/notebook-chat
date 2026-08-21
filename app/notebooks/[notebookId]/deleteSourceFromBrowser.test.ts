import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteSourceFromBrowser } from './deleteSourceFromBrowser'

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

const deleteIt = (sourceId = 'aqueduct-maintenance') => deleteSourceFromBrowser(sourceId)

describe('a source deleted from the notebook holding it', () => {
  it('is asked for as the removal of that source', async () => {
    answering(204)

    await deleteIt()

    expect(fetchStub).toHaveBeenCalledWith(
      '/api/sources/aqueduct-maintenance',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('escapes the source id, which arrives from a record rather than from us', async () => {
    answering(204)

    await deleteIt('a source/../elsewhere')

    expect(fetchStub.mock.calls[0][0]).toBe('/api/sources/a%20source%2F..%2Felsewhere')
  })

  it('comes back as deleted, which is the whole of what there is to say about it', async () => {
    answering(204)

    await expect(deleteIt()).resolves.toEqual({ removed: true })
  })

  it('is deleted only on the one answer that says so, not on any agreeable status', async () => {
    // A gateway or a captive portal answering `200` in its place would otherwise take the source
    // off the screen while the notebook still holds it.
    answering(200)

    await expect(deleteIt()).resolves.toMatchObject({ removed: false })
  })

  it('is deleted when the server has no such source, that being the state asked for', async () => {
    // Confirming twice, or in a second tab: the source is not in the notebook, which is what the
    // reader wanted, and telling them it went wrong would be telling them to try it again.
    answering(404, { message: 'No such source.' })

    await expect(deleteIt()).resolves.toEqual({ removed: true })
  })

  it('carries back the reason the server gave, which is worded for a reader', async () => {
    answering(503, { message: 'This source could not be removed from the search index.' })

    await expect(deleteIt()).resolves.toEqual({
      removed: false,
      message: 'This source could not be removed from the search index.',
    })
  })

  it('says something of its own when the refusal carried no words for a reader', async () => {
    answering(502, '<html>a gateway said no</html>')

    const removal = await deleteIt()

    expect(removal).toMatchObject({ removed: false })
    expect(removal).not.toMatchObject({ message: expect.stringContaining('html') })
  })

  it('says something of its own when no answer arrived at all', async () => {
    fetchStub.mockRejectedValue(new Error('the connection went'))

    await expect(deleteIt()).resolves.toEqual({
      removed: false,
      message: 'The source could not be deleted. Try again in a moment.',
    })
  })

  it('gives the request up rather than waiting on a connection that hangs', async () => {
    answering(204)

    await deleteIt()

    expect(fetchStub.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })
})
