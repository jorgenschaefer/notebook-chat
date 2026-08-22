import { beforeEach, describe, expect, it, vi } from 'vitest'
import { askTheServerToRemove, type Removal } from './askTheServerToRemove'
import { deleteNotebookFromBrowser } from './deleteNotebookFromBrowser'

// The removal protocol is stood in for below rather than the browser's `fetch`, so that no
// status, no body and no field a refusal is read from is named twice. Which answer means what is
// the protocol's own and is pinned beside it in `askTheServerToRemove.test.ts`; what is left is
// this function's alone - the address and the wording it hands in, and that it hands the
// protocol's answer straight back.
vi.mock('./askTheServerToRemove', () => ({ askTheServerToRemove: vi.fn() }))

const askTheServerToRemoveStub = vi.mocked(askTheServerToRemove)

beforeEach(() => {
  askTheServerToRemoveStub.mockReset()
  askTheServerToRemoveStub.mockResolvedValue({ removed: true })
})

const deleteIt = (notebookId = 'roman-aqueducts') => deleteNotebookFromBrowser(notebookId)

const theAddressAskedAt = () => askTheServerToRemoveStub.mock.calls[0][0]
const theWordingToFallBackOn = () => askTheServerToRemoveStub.mock.calls[0][1]

describe('a notebook its owner asked to delete', () => {
  it('is asked for at that notebook’s address', async () => {
    await deleteIt()

    expect(theAddressAskedAt()).toBe('/api/notebooks/roman-aqueducts')
  })

  it('escapes the notebook id, which arrives from a record rather than from us', async () => {
    await deleteIt('a notebook/../elsewhere')

    expect(theAddressAskedAt()).toBe('/api/notebooks/a%20notebook%2F..%2Felsewhere')
  })

  it('is asked for with a wording of our own to fall back on', async () => {
    await deleteIt()

    expect(theWordingToFallBackOn()).toBe(
      'The notebook could not be deleted. Try again in a moment.',
    )
  })
})

describe('a notebook the server deleted', () => {
  it('comes back as deleted, which is the whole of what there is to say about it', async () => {
    const gone: Removal = { removed: true }
    askTheServerToRemoveStub.mockResolvedValue(gone)

    await expect(deleteIt()).resolves.toBe(gone)
  })
})

describe('a notebook the server would not delete', () => {
  it('comes back with what the server said, which is worded for its reader', async () => {
    const whatTheServerSaid = 'Its search index would not release it, so nothing was deleted.'
    const refusal: Removal = { removed: false, message: whatTheServerSaid }
    askTheServerToRemoveStub.mockResolvedValue(refusal)

    const answer = await deleteIt()

    // The very answer it was handed, and its wording still the server's. Both are needed: a
    // caller that overwrote the message on the answer in place would satisfy the first of these
    // and not the second, and it is the message that reaches the reader.
    expect(answer).toBe(refusal)
    expect(answer).toEqual({ removed: false, message: whatTheServerSaid })
  })
})
