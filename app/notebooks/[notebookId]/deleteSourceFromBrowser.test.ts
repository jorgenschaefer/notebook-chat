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

const answering = (status: number) => fetchStub.mockResolvedValue(new Response(null, { status }))

const deleteIt = (sourceId = 'aqueduct-maintenance') => deleteSourceFromBrowser(sourceId)

// How a removal is asked for, and which answer to it means what, is the removal protocol's, and
// is pinned beside it in `askTheServerToRemove.test.ts`. What this function decides - the address
// and the wording it hands in - and that it hands the protocol's answer back, is below.

describe('a source deleted from the notebook holding it', () => {
  it('is asked for at that source’s address', async () => {
    answering(204)

    await deleteIt()

    expect(fetchStub.mock.calls[0][0]).toBe('/api/sources/aqueduct-maintenance')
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
})

describe('a source the server would not delete', () => {
  it('is reported in words of our own when the refusal carried none', async () => {
    answering(500)

    await expect(deleteIt()).resolves.toEqual({
      removed: false,
      message: 'The source could not be deleted. Try again in a moment.',
    })
  })
})
