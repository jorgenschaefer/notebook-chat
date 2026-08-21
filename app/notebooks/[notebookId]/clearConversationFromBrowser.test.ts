import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearConversationFromBrowser } from './clearConversationFromBrowser'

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

const clear = (notebookId = 'aqueducts') => clearConversationFromBrowser(notebookId)

describe('a conversation cleared from the notebook it belongs to', () => {
  it('is asked for as the removal of that notebook’s conversation', async () => {
    answering(204)

    await clear()

    expect(fetchStub).toHaveBeenCalledWith(
      '/api/notebooks/aqueducts/conversation',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('escapes the notebook id, which arrives from a route segment rather than from us', async () => {
    answering(204)

    await clear('a notebook/../elsewhere')

    expect(fetchStub.mock.calls[0][0]).toBe('/api/notebooks/a%20notebook%2F..%2Felsewhere/conversation')
  })

  it('comes back as cleared, which is the whole of what there is to say about it', async () => {
    answering(204)

    await expect(clear()).resolves.toEqual({ cleared: true })
  })
})

describe('a clearing the server took too long over', () => {
  it('is given up on, and reported as something the reader can ask for again', async () => {
    // The deadline as the browser would fire it: the signal is already spent, and the request
    // ends on it rather than on anything the server said.
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(
      AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError')),
    )
    fetchStub.mockImplementation((_url: string, sent: { signal: AbortSignal }) =>
      Promise.reject(sent.signal.reason),
    )

    await expect(clear()).resolves.toEqual({
      cleared: false,
      message: 'The conversation could not be cleared. Try again in a moment.',
    })
    expect(AbortSignal.timeout).toHaveBeenCalledWith(10_000)
  })
})

describe('a clearing that was refused', () => {
  it('is reported in the words the refusal came with, which a reader can act on', async () => {
    answering(404, { message: 'No such notebook.' })

    await expect(clear()).resolves.toEqual({ cleared: false, message: 'No such notebook.' })
  })

  it.each([
    ['the request never arrived', () => fetchStub.mockRejectedValue(new Error('offline'))],
    ['a gateway answered instead of the application, and answered that it was fine', () => fetchStub.mockResolvedValue(new Response('<html>', { status: 200 }))],
    ['something answered that was not this application at all', () => fetchStub.mockResolvedValue(new Response('<html>', { status: 502 }))],
    ['the refusal carried no words of its own', () => answering(500, {})],
  ])('is reported as something to try again when it carried nothing to show: %s', async (
    _case,
    happening,
  ) => {
    happening()

    await expect(clear()).resolves.toEqual({
      cleared: false,
      message: 'The conversation could not be cleared. Try again in a moment.',
    })
  })
})
