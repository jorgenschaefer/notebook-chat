import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askTheServerToRemove } from './askTheServerToRemove'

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

// An address and a wording of this file's own: what is being removed decides both, and nothing
// else about the asking differs. Naming a real one here would tie the protocol to one caller.
const THE_THING_COULD_NOT_BE_REMOVED = 'The thing could not be removed. Try again in a moment.'

const removeIt = () => askTheServerToRemove('/api/things/one', THE_THING_COULD_NOT_BE_REMOVED)

describe('a removal the server carried out', () => {
  it('is asked for as a deletion at the address it was handed', async () => {
    answering(204)

    await removeIt()

    expect(fetchStub).toHaveBeenCalledWith(
      '/api/things/one',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('comes back as removed, which is the whole of what there is to say about it', async () => {
    answering(204)

    await expect(removeIt()).resolves.toEqual({ removed: true })
  })
})

describe('a removal that found nothing there', () => {
  it('counts as removed, that being the state its reader asked for', async () => {
    // Confirming twice, or removing it in a second tab: the thing is not there, which is what
    // the reader wanted, and telling them it went wrong would be telling them to try it again.
    answering(404, { message: 'No such thing.' })

    await expect(removeIt()).resolves.toEqual({ removed: true })
  })
})

describe('a removal the server took too long over', () => {
  it('is given up on, and reported as something the reader can ask for again', async () => {
    // The deadline as the browser would fire it: the signal is already spent, and the request
    // ends on it rather than on anything the server said. The duration is the protocol's own,
    // which is why it is named here and by no caller.
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(
      AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError')),
    )
    fetchStub.mockImplementation((_url: string, sent: { signal: AbortSignal }) =>
      Promise.reject(sent.signal.reason),
    )

    await expect(removeIt()).resolves.toEqual({
      removed: false,
      message: THE_THING_COULD_NOT_BE_REMOVED,
    })
    expect(AbortSignal.timeout).toHaveBeenCalledWith(10_000)
  })
})

describe('a removal that did not come back as done', () => {
  it('is reported in the words the refusal came with, which a reader can act on', async () => {
    answering(503, { message: 'This thing could not be removed from the search index.' })

    await expect(removeIt()).resolves.toEqual({
      removed: false,
      message: 'This thing could not be removed from the search index.',
    })
  })

  it('takes no agreeable status for an answer, only the one that says it is gone', async () => {
    // A gateway or a captive portal answering `200` in its place would otherwise take the thing
    // off the screen while the account still holds every byte of it.
    answering(200)

    await expect(removeIt()).resolves.toEqual({
      removed: false,
      message: THE_THING_COULD_NOT_BE_REMOVED,
    })
  })

  it.each([
    ['the answer never arrived at all', () => fetchStub.mockRejectedValue(new Error('offline'))],
    [
      'something answered that was not this application',
      () => fetchStub.mockResolvedValue(new Response('<html>a gateway said no</html>', {
        status: 502,
      })),
    ],
    ['the refusal carried no words of its own', () => answering(500, {})],
  ])("is reported in the caller's own words when it carried nothing to show: %s", async (
    _case,
    happening,
  ) => {
    happening()

    await expect(removeIt()).resolves.toEqual({
      removed: false,
      message: THE_THING_COULD_NOT_BE_REMOVED,
    })
  })
})
