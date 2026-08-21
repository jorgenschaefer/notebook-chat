import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findDocumentsDisplayedAs, type IndexedDocument } from '@/lib/gemini/fileSearchStore'
import { awaitIndexedDocument, INDEXING_POLL_ATTEMPTS } from './indexedDocument'

vi.mock('@/lib/gemini/fileSearchStore', () => ({ findDocumentsDisplayedAs: vi.fn() }))

const findDocumentsDisplayedAsStub = vi.mocked(findDocumentsDisplayedAs)

const document = (state: IndexedDocument['state']): IndexedDocument => ({
  name: 'fileSearchStores/aqueducts-123/documents/maintenance-abc',
  state,
})

/** Lets every scheduled wait between polls elapse, so a test spends no real time waiting. */
async function letThePollingRun(outcome: Promise<unknown>): Promise<void> {
  // Listened to before the clock moves, not after: the wait gives up while the timers are being
  // run forward, and a rejection nothing is listening for at that moment is an unhandled one -
  // which fails the run whatever the assertion afterwards goes on to say about it.
  const settled = outcome.catch(() => undefined)

  await vi.advanceTimersByTimeAsync(60_000)
  await settled
}

beforeEach(() => {
  vi.useFakeTimers()
  findDocumentsDisplayedAsStub.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('a document the store has finished indexing', () => {
  it('is answered with the name that will one day delete it', async () => {
    findDocumentsDisplayedAsStub.mockResolvedValue([document('STATE_ACTIVE')])

    await expect(awaitIndexedDocument('fileSearchStores/aqueducts-123', 'src-1')).resolves.toBe(
      'fileSearchStores/aqueducts-123/documents/maintenance-abc',
    )
  })

  it('is looked for by the display name the upload gave it, in the notebook’s own store', async () => {
    findDocumentsDisplayedAsStub.mockResolvedValue([document('STATE_ACTIVE')])

    await awaitIndexedDocument('fileSearchStores/aqueducts-123', 'src-1')

    expect(findDocumentsDisplayedAsStub).toHaveBeenCalledWith(
      'fileSearchStores/aqueducts-123',
      'src-1',
    )
  })
})

describe('a document the store is still working on', () => {
  it('is waited for, and answered once it becomes active', async () => {
    findDocumentsDisplayedAsStub
      .mockResolvedValueOnce([document('STATE_PENDING')])
      .mockResolvedValueOnce([document('STATE_PENDING')])
      .mockResolvedValue([document('STATE_ACTIVE')])

    const indexed = awaitIndexedDocument('fileSearchStores/aqueducts-123', 'src-1')
    await vi.advanceTimersByTimeAsync(60_000)

    await expect(indexed).resolves.toBe('fileSearchStores/aqueducts-123/documents/maintenance-abc')
  })

  it('is waited for while it has not been listed at all yet, which upload leaves it as', async () => {
    findDocumentsDisplayedAsStub.mockResolvedValueOnce([]).mockResolvedValue([
      document('STATE_ACTIVE'),
    ])

    const indexed = awaitIndexedDocument('fileSearchStores/aqueducts-123', 'src-1')
    await vi.advanceTimersByTimeAsync(60_000)

    await expect(indexed).resolves.toBe('fileSearchStores/aqueducts-123/documents/maintenance-abc')
  })

  it('is given up on rather than waited for forever, since the function has a limit of its own', async () => {
    findDocumentsDisplayedAsStub.mockResolvedValue([document('STATE_PENDING')])

    const indexed = awaitIndexedDocument('fileSearchStores/aqueducts-123', 'src-1')
    await letThePollingRun(indexed)

    await expect(indexed).rejects.toThrow(/still/i)
    expect(findDocumentsDisplayedAsStub).toHaveBeenCalledTimes(INDEXING_POLL_ATTEMPTS)
  })
})

describe('a document the store could not index', () => {
  it('is a failure rather than something to keep waiting on', async () => {
    findDocumentsDisplayedAsStub.mockResolvedValue([document('STATE_FAILED')])

    const indexed = awaitIndexedDocument('fileSearchStores/aqueducts-123', 'src-1')
    await letThePollingRun(indexed)

    await expect(indexed).rejects.toThrow(/failed/i)
    // Asked once and not waited on: there is nothing a failed document is going to become.
    expect(findDocumentsDisplayedAsStub).toHaveBeenCalledTimes(1)
  })
})

describe('a display name that more than one document answers to', () => {
  it('is a broken promise about the store, and is refused rather than picked between', async () => {
    findDocumentsDisplayedAsStub.mockResolvedValue([
      document('STATE_ACTIVE'),
      { name: 'fileSearchStores/aqueducts-123/documents/maintenance-xyz', state: 'STATE_ACTIVE' },
    ])

    const indexed = awaitIndexedDocument('fileSearchStores/aqueducts-123', 'src-1')
    await letThePollingRun(indexed)

    await expect(indexed).rejects.toThrow(/more than one/i)
  })
})
