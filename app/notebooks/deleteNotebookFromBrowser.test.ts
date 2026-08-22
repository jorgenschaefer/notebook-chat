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

const answering = (status: number) => fetchStub.mockResolvedValue(new Response(null, { status }))

const deleteIt = (notebookId = 'roman-aqueducts') => deleteNotebookFromBrowser(notebookId)

// How a removal is asked for, and which answer to it means what, is the removal protocol's, and
// is pinned beside it in `askTheServerToRemove.test.ts`. What this function decides - the address
// and the wording it hands in - and that it hands the protocol's answer back, is below.

describe('a notebook deleted by its owner', () => {
  it('is asked for at that notebook’s address', async () => {
    answering(204)

    await deleteIt()

    expect(fetchStub.mock.calls[0][0]).toBe('/api/notebooks/roman-aqueducts')
  })

  it('escapes the notebook id, which arrives from a record rather than from us', async () => {
    answering(204)

    await deleteIt('a notebook/../elsewhere')

    expect(fetchStub.mock.calls[0][0]).toBe('/api/notebooks/a%20notebook%2F..%2Felsewhere')
  })

  it('comes back as deleted, which is the whole of what there is to say about it', async () => {
    answering(204)

    await expect(deleteIt()).resolves.toEqual({ removed: true })
  })
})

describe('a notebook the server would not delete', () => {
  it('is reported in words of our own when the refusal carried none', async () => {
    answering(500)

    await expect(deleteIt()).resolves.toEqual({
      removed: false,
      message: 'The notebook could not be deleted. Try again in a moment.',
    })
  })
})
