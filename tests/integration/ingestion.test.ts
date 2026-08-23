import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readStoredPdf } from '@/lib/blob/uploadedPdfStore'
import {
  createFileSearchStore,
  deleteDocumentFromFileSearchStore,
  deleteFileSearchStore,
  findDocumentsDisplayedAs,
  uploadDocumentToFileSearchStore,
  type DocumentToIndex,
  type IndexedDocument,
} from '@/lib/gemini/fileSearchStore'
import {
  DELIVERIES_BEFORE_INGESTION_IS_ABANDONED,
  ingestSource,
} from '@/lib/ingestion/ingestSource'
import {
  claimFileSearchStoreForNotebook,
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  deleteSourceOwnedBy,
  getNotebookOwnedBy,
  getSourceToIngestOwnedBy,
  recordSourceIndexed,
} from '@/lib/notebooks/notebookStore'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'
import { createTestAccount, removeTestAccounts } from './testAccounts'

vi.mock('@/lib/blob/uploadedPdfStore', () => ({ readStoredPdf: vi.fn() }))
vi.mock('@/lib/gemini/fileSearchStore', () => ({
  createFileSearchStore: vi.fn(),
  deleteFileSearchStore: vi.fn(),
  uploadDocumentToFileSearchStore: vi.fn(),
  findDocumentsDisplayedAs: vi.fn(),
  deleteDocumentFromFileSearchStore: vi.fn(),
}))

/** A document as the pretend store holds it: what it is called, and what was put in it. */
interface StoredDocument extends IndexedDocument {
  displayName: string
  text: string
  contentType: string
}

/**
 * A stand-in for Gemini's File Search: enough of a store to tell one from two, to lose a
 * document when it is deleted, and to hand back what was uploaded.
 */
const stores = new Map<string, StoredDocument[]>()

/** What a document reports the next time it is looked at, which a test moves to drive US-5.7. */
let indexingEndsWith: IndexedDocument['state'] = 'STATE_ACTIVE'

let storesEverCreated: string[] = []

function pretendTheStoreWorks(): void {
  vi.mocked(createFileSearchStore).mockImplementation(async (displayName) => {
    const name = `fileSearchStores/${displayName}-${storesEverCreated.length}`
    storesEverCreated.push(name)
    stores.set(name, [])

    return name
  })

  vi.mocked(deleteFileSearchStore).mockImplementation(async (storeName) => {
    stores.delete(storeName)
  })

  vi.mocked(uploadDocumentToFileSearchStore).mockImplementation(uploadIntoTheStore)

  vi.mocked(findDocumentsDisplayedAs).mockImplementation(async (storeName, displayName) =>
    (stores.get(storeName) ?? []).filter((document) => document.displayName === displayName),
  )

  vi.mocked(deleteDocumentFromFileSearchStore).mockImplementation(async (documentName) => {
    for (const documents of stores.values()) {
      const at = documents.findIndex((document) => document.name === documentName)

      if (at >= 0) documents.splice(at, 1)
    }
  })
}

/** What the pretend store does with a document, on its own so a test can do it and then more. */
async function uploadIntoTheStore(storeName: string, document: DocumentToIndex): Promise<void> {
  const documents = stores.get(storeName)

  if (!documents) throw new Error(`there is no store called ${storeName}`)

  documents.push({
    name: `${storeName}/documents/${document.displayName}-${documents.length}`,
    state: indexingEndsWith,
    displayName: document.displayName,
    text: await document.contents.text(),
    contentType: document.contents.type,
  })
}

/** Every document in every surviving store, which is how "exactly one" is counted. */
const everythingIndexed = () => [...stores.values()].flat()

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@ingestion-test.invalid'

let owner = ''
let notebookId = ''
let sourceId = ''

async function addPastedText(toNotebook = notebookId, title = 'Aqueduct maintenance') {
  const creation = await createSourceInNotebookOwnedBy(owner, toNotebook, {
    title,
    kind: 'TEXT',
    textBody: 'The arches were laid in courses.',
  })

  if (!creation.created) throw new Error('the source could not be created')

  return creation.source.id
}

const deliver = (delivered = 1, source = sourceId) =>
  ingestSource({ ownerId: owner, sourceId: source }, { deliveryCount: delivered })

/**
 * Both ends of the deliveries a failure is thrown back on: the first, where a source has only
 * just started, and the last-but-one, which is the boundary a consumer that gave up one delivery
 * early would cross.
 */
const deliveriesWithMoreToCome = [1, DELIVERIES_BEFORE_INGESTION_IS_ABANDONED - 1]

const theSource = () => getSourceToIngestOwnedBy(owner, sourceId)

beforeEach(async () => {
  stores.clear()
  storesEverCreated = []
  indexingEndsWith = 'STATE_ACTIVE'
  vi.mocked(readStoredPdf).mockReset()
  vi.mocked(createFileSearchStore).mockReset()
  vi.mocked(deleteFileSearchStore).mockReset()
  vi.mocked(uploadDocumentToFileSearchStore).mockReset()
  vi.mocked(findDocumentsDisplayedAs).mockReset()
  vi.mocked(deleteDocumentFromFileSearchStore).mockReset()
  pretendTheStoreWorks()

  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  notebookId = (await createNotebookOwnedBy(owner, 'Roman aqueducts')).id
  sourceId = await addPastedText()
})

afterEach(async () => {
  await removeTestAccounts(testDomain)
})

describe('a pasted-text source the queue delivers', () => {
  it('is ready to be questioned once the store reports it indexed', async () => {
    await deliver()

    expect(await theSource()).toMatchObject({ status: 'READY' })
  })

  it('remembers the document that will one day delete it, which the store named', async () => {
    await deliver()

    expect((await theSource())?.geminiDocumentName).toBe(everythingIndexed()[0].name)
  })

  it('is uploaded as plain text, exactly as it was pasted', async () => {
    await deliver()

    expect(everythingIndexed()).toMatchObject([
      { text: 'The arches were laid in courses.', contentType: 'text/plain' },
    ])
  })

  it('is uploaded under its own id, which is the only handle a citation will carry back', async () => {
    await deliver()

    expect(everythingIndexed()).toMatchObject([{ displayName: sourceId }])
  })

  it('is indexing while the consumer works, so a reader is not told it is still waiting', async () => {
    const seenPartWay: string[] = []
    vi.mocked(uploadDocumentToFileSearchStore).mockImplementationOnce(async () => {
      seenPartWay.push((await theSource())?.status ?? 'gone')
      throw new Error('stopped here, where the status is the whole point')
    })

    await deliver().catch(() => undefined)

    expect(seenPartWay).toEqual(['INDEXING'])
  })
})

describe('an uploaded PDF the queue delivers', () => {
  let pdfSourceId = ''

  const deliverThePdf = (delivered = 1) =>
    ingestSource({ ownerId: owner, sourceId: pdfSourceId }, { deliveryCount: delivered })

  const thePdfSource = () => getSourceToIngestOwnedBy(owner, pdfSourceId)

  beforeEach(async () => {
    const creation = await createSourceInNotebookOwnedBy(owner, notebookId, {
      title: 'aqueducts.pdf',
      kind: 'PDF',
    })

    if (!creation.created) throw new Error('the source could not be created')

    pdfSourceId = creation.source.id
    vi.mocked(readStoredPdf).mockResolvedValue(
      new Blob(['%PDF-1.7 the arches'], { type: 'application/pdf' }),
    )
  })

  it('is read from storage at the pathname its own id derives, and nowhere else', async () => {
    await deliverThePdf()

    expect(vi.mocked(readStoredPdf)).toHaveBeenCalledWith(blobPathnameForSource(pdfSourceId))
  })

  it('is uploaded into the store the notebook was given, as the PDF that was stored', async () => {
    await deliverThePdf()

    expect((await getNotebookOwnedBy(owner, notebookId))?.fileSearchStoreName).toBe(
      storesEverCreated[0],
    )
    expect(everythingIndexed()).toMatchObject([
      { text: '%PDF-1.7 the arches', contentType: 'application/pdf' },
    ])
  })

  it('is uploaded under its own id, which is the only handle a citation will carry back', async () => {
    await deliverThePdf()

    expect(everythingIndexed()).toMatchObject([{ displayName: pdfSourceId }])
  })

  it('is ready to be questioned once the store reports it indexed, and not before', async () => {
    await deliverThePdf()

    expect(await thePdfSource()).toMatchObject({
      status: 'READY',
      geminiDocumentName: everythingIndexed()[0].name,
    })
  })

  it('is not ready when the store reports it could not index the document', async () => {
    indexingEndsWith = 'STATE_FAILED'

    await deliverThePdf().catch(() => undefined)

    expect(await thePdfSource()).toMatchObject({ status: 'INDEXING', geminiDocumentName: null })
  })

  it('is ready only once the store has stopped saying it is still reading the document', async () => {
    const asTheStoreHasIt = vi.mocked(findDocumentsDisplayedAs).getMockImplementation()!
    let timesTheDocumentWasSeen = 0

    // Still being read the first time it is looked at, and done the next. The upload reports
    // success long before any of this, so the document's own state is the only evidence there is.
    vi.mocked(findDocumentsDisplayedAs).mockImplementation(async (storeName, displayName) => {
      const found = await asTheStoreHasIt(storeName, displayName)

      if (found.length) timesTheDocumentWasSeen += 1

      return found.map((document) => ({
        ...document,
        state: timesTheDocumentWasSeen > 1 ? ('STATE_ACTIVE' as const) : ('STATE_PENDING' as const),
      }))
    })

    await deliverThePdf()

    expect(timesTheDocumentWasSeen).toBeGreaterThan(1)
    expect(await thePdfSource()).toMatchObject({ status: 'READY' })
  })

  it('is thrown back at the queue when the file cannot be read from storage', async () => {
    vi.mocked(readStoredPdf).mockRejectedValue(new Error('the store said no'))

    await expect(deliverThePdf()).rejects.toThrow()
    expect(vi.mocked(uploadDocumentToFileSearchStore)).not.toHaveBeenCalled()
  })

  it('costs the notebook no search index when the file cannot be read, since none was used', async () => {
    vi.mocked(readStoredPdf).mockRejectedValue(new Error('the store said no'))

    await deliverThePdf().catch(() => undefined)

    expect(vi.mocked(createFileSearchStore)).not.toHaveBeenCalled()
    expect((await getNotebookOwnedBy(owner, notebookId))?.fileSearchStoreName).toBeNull()
  })

  it.each(deliveriesWithMoreToCome)(
    'is still indexing when the file cannot be read on delivery %i, which is not the last one',
    async (delivered) => {
      vi.mocked(readStoredPdf).mockRejectedValue(new Error('the store said no'))

      await deliverThePdf(delivered).catch(() => undefined)

      expect(await thePdfSource()).toMatchObject({ status: 'INDEXING' })
    },
  )

  it('is failed once the deliveries are spent, naming the step it could not get past', async () => {
    vi.mocked(readStoredPdf).mockResolvedValue(null)

    await deliverThePdf(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)

    expect(await thePdfSource()).toMatchObject({ status: 'FAILED' })
    expect((await thePdfSource())?.errorMessage).toMatch(/read back|storage|uploaded file/i)
  })
})

describe('the File Search store a notebook’s first source needs', () => {
  it('is created and put on the notebook, which had none', async () => {
    await deliver()

    expect((await getNotebookOwnedBy(owner, notebookId))?.fileSearchStoreName).toBe(
      storesEverCreated[0],
    )
  })

  it('is not created a second time for the notebook’s second source', async () => {
    await deliver()
    await deliver(1, await addPastedText())

    expect(storesEverCreated).toHaveLength(1)
    expect(everythingIndexed()).toHaveLength(2)
  })
})

describe('two first sources of one notebook delivered at the same time', () => {
  /** Holds every arrival until they have all arrived, so the race is run rather than described. */
  function whereEveryoneWaitsFor(participants: number): () => Promise<void> {
    let arrived = 0
    let everyoneIsHere = () => {}
    const meeting = new Promise<void>((resolve) => {
      everyoneIsHere = resolve
    })

    return async () => {
      if (++arrived >= participants) everyoneIsHere()

      await meeting
    }
  }

  beforeEach(() => {
    const meet = whereEveryoneWaitsFor(2)
    const createStore = vi.mocked(createFileSearchStore).getMockImplementation()

    // Both consumers create their store before either gets to claim one, which is the only
    // ordering in which two stores can exist at once and one of them has to be given up.
    vi.mocked(createFileSearchStore).mockImplementation(async (displayName) => {
      const created = await createStore!(displayName)
      await meet()

      return created
    })
  })

  it('leave the notebook holding one store, and the loser deletes what it made', async () => {
    await Promise.all([deliver(), deliver(1, await addPastedText())])

    expect(storesEverCreated).toHaveLength(2)
    expect([...stores.keys()]).toHaveLength(1)
  })

  it('both index into the store the notebook ended up holding', async () => {
    await Promise.all([deliver(), deliver(1, await addPastedText())])

    const survivor = (await getNotebookOwnedBy(owner, notebookId))?.fileSearchStoreName

    expect(stores.get(survivor ?? '')).toHaveLength(2)
  })

  it('both index even when the loser cannot throw away the store it made', async () => {
    vi.mocked(deleteFileSearchStore).mockRejectedValue(new Error('the store said no'))
    const second = await addPastedText()

    await Promise.all([deliver(), deliver(1, second)])

    // The store it lost with is left behind, which is the price; what neither consumer does is
    // give up on a source that had a perfectly good store to be indexed into all along.
    expect(await theSource()).toMatchObject({ status: 'READY' })
    expect(await getSourceToIngestOwnedBy(owner, second)).toMatchObject({ status: 'READY' })
  })
})

describe('an ingestion message delivered a second time', () => {
  it('leaves the source ready and puts no second document in the store', async () => {
    await deliver()
    await deliver(2)

    expect(everythingIndexed()).toHaveLength(1)
    expect(await theSource()).toMatchObject({ status: 'READY' })
  })

  it('does not upload again once the source is ready, which is where it stops', async () => {
    await deliver()
    await deliver(2)

    expect(vi.mocked(uploadDocumentToFileSearchStore)).toHaveBeenCalledTimes(1)
  })

  it('removes what an interrupted attempt left behind before uploading afresh', async () => {
    // The case a recorded document name cannot catch: the upload landed, and the consumer died
    // before the row could be written. The row says nothing was uploaded; the store disagrees.
    vi.mocked(uploadDocumentToFileSearchStore).mockImplementationOnce(async (store, document) => {
      await vi
        .mocked(uploadDocumentToFileSearchStore)
        .getMockImplementation()!(store, document)
      throw new Error('the consumer died on the way back')
    })

    await deliver(1).catch(() => undefined)
    await deliver(2)

    expect(everythingIndexed()).toHaveLength(1)
    expect(await theSource()).toMatchObject({ status: 'READY' })
  })

  it('leaves no document the store gave up on sitting beside the one that worked', async () => {
    indexingEndsWith = 'STATE_FAILED'
    await deliver(1).catch(() => undefined)

    indexingEndsWith = 'STATE_ACTIVE'
    await deliver(2)

    expect(everythingIndexed()).toMatchObject([{ state: 'STATE_ACTIVE' }])
  })
})

describe('a delivery whose upload fails with attempts still to come', () => {
  beforeEach(() => {
    vi.mocked(uploadDocumentToFileSearchStore).mockRejectedValue(new Error('the store said no'))
  })

  it('is thrown back at the queue, which is what asks for the next attempt', async () => {
    await expect(deliver(1)).rejects.toThrow()
  })

  it('leaves the source indexing, so a reader is not told to give up on it', async () => {
    await deliver(1).catch(() => undefined)

    expect(await theSource()).toMatchObject({ status: 'INDEXING', errorMessage: null })
  })

  it.each(deliveriesWithMoreToCome)(
    'is still indexing on delivery %i, which is not the last one',
    async (delivered) => {
      await deliver(delivered).catch(() => undefined)

      expect(await theSource()).toMatchObject({ status: 'INDEXING' })
    },
  )
})

describe('a delivery that cannot make the notebook’s store, with attempts still to come', () => {
  beforeEach(() => {
    vi.mocked(createFileSearchStore).mockRejectedValue(new Error('the store said no'))
  })

  it.each(deliveriesWithMoreToCome)(
    'is still indexing on delivery %i, which is not the last one',
    async (delivered) => {
      await deliver(delivered).catch(() => undefined)

      expect(await theSource()).toMatchObject({ status: 'INDEXING' })
    },
  )
})

describe('a delivery that fails with no attempts left', () => {
  beforeEach(() => {
    vi.mocked(uploadDocumentToFileSearchStore).mockRejectedValue(new Error('the store said no'))
  })

  it('is not thrown back, because a message thrown back is a message delivered again', async () => {
    await expect(deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)).resolves.toBeUndefined()
  })

  it('leaves the source failed, with a reason naming the step it failed on', async () => {
    await deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)

    const source = await theSource()

    expect(source).toMatchObject({ status: 'FAILED' })
    // Five spelt out rather than read off the constant, which is what every other test here
    // does: between them they would agree on any number of deliveries at all.
    expect(source?.errorMessage).toContain('after 5 attempts')
    expect(source?.errorMessage).toMatch(/search index/i)
    // Nothing of the machinery's own words: what failed is the user's business, how is not.
    expect(source?.errorMessage).not.toMatch(/the store said no|Error|stack/)
  })

  it('says why in the runtime log, which is the only place the cause ever survives', async () => {
    // Every other delivery is thrown back, and the queue logs what it caught. This one is not,
    // so unless it says so itself the reason a source died is gone.
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})

    await deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)

    expect(said).toHaveBeenCalledWith(expect.stringContaining(sourceId), expect.any(Error))

    said.mockRestore()
  })

  it('names the step, so two different failures do not read identically', async () => {
    // One notebook has nowhere to put its sources; the other gets as far as the upload, which
    // this block has already made fail. Two steps, and so two things to tell the reader.
    vi.mocked(createFileSearchStore).mockRejectedValue(new Error('the store said no'))
    const otherSourceId = await addPastedText(
      (await createNotebookOwnedBy(owner, 'Roman roads')).id,
    )
    stores.set('fileSearchStores/already-there', [])
    await claimFileSearchStoreForNotebook(owner, notebookId, 'fileSearchStores/already-there')

    await deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED, otherSourceId)
    await deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)

    const failedOnItsStore = await getSourceToIngestOwnedBy(owner, otherSourceId)

    expect(failedOnItsStore?.errorMessage).toMatch(/search index for this notebook/i)
    expect((await theSource())?.errorMessage).toMatch(/sent to the search index/i)
  })

  it('names the clearing-out step too, which is the one that runs before any upload', async () => {
    vi.mocked(deleteDocumentFromFileSearchStore).mockRejectedValue(new Error('the store said no'))
    stores.set('fileSearchStores/already-there', [
      {
        name: 'fileSearchStores/already-there/documents/half-done',
        state: 'STATE_FAILED',
        displayName: sourceId,
        text: 'The arches were laid in courses.',
        contentType: 'text/plain',
      },
    ])
    await claimFileSearchStoreForNotebook(owner, notebookId, 'fileSearchStores/already-there')

    await deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)

    expect((await theSource())?.errorMessage).toMatch(/earlier copy of this source/i)
  })
})

describe('a document the store reports it could not index', () => {
  beforeEach(() => {
    indexingEndsWith = 'STATE_FAILED'
  })

  it('is a failed step rather than a source anybody can be answered from', async () => {
    await deliver(1).catch(() => undefined)

    expect(await theSource()).toMatchObject({ status: 'INDEXING', geminiDocumentName: null })
  })

  it('lands the source in failed once the deliveries are spent', async () => {
    await deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)

    expect(await theSource()).toMatchObject({ status: 'FAILED', geminiDocumentName: null })
  })

  it('is taken out of the store on the way, since no later delivery will clear it', async () => {
    await deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)

    expect(everythingIndexed()).toEqual([])
  })
})

describe('a source given up on with something of it already in the store', () => {
  it('is still failed when the store will not let go of it, which is not the reader’s problem', async () => {
    vi.mocked(uploadDocumentToFileSearchStore).mockRejectedValue(new Error('the store said no'))
    vi.mocked(deleteDocumentFromFileSearchStore).mockRejectedValue(new Error('nor that'))
    stores.set('fileSearchStores/already-there', [
      {
        name: 'fileSearchStores/already-there/documents/half-done',
        state: 'STATE_FAILED',
        displayName: sourceId,
        text: 'The arches were laid in courses.',
        contentType: 'text/plain',
      },
    ])
    await claimFileSearchStoreForNotebook(owner, notebookId, 'fileSearchStores/already-there')

    await expect(deliver(DELIVERIES_BEFORE_INGESTION_IS_ABANDONED)).resolves.toBeUndefined()
    expect(await theSource()).toMatchObject({ status: 'FAILED' })
  })
})

describe('a notebook that goes away while its first store is being made', () => {
  beforeEach(() => {
    vi.mocked(createFileSearchStore).mockImplementation(async (displayName) => {
      const name = `fileSearchStores/${displayName}-orphan`
      stores.set(name, [])
      // Gone before the claim is made, which is the one way a claim can fail outright: the
      // store exists on Gemini's side with no row anywhere that will ever point at it.
      await removeTestAccounts(testDomain)

      return name
    })
  })

  it('is thrown back at the queue rather than swallowed, since nothing was indexed', async () => {
    await expect(deliver(1)).rejects.toThrow()
  })

  it('leaves the store it made alone, because a claim that failed may still have been made', async () => {
    // The alternative is worse than the empty store this leaves behind: a claim lost on the way
    // back looks exactly like one never written, and deleting then would take the store out from
    // under a notebook that had just started pointing at it.
    await deliver(1).catch(() => undefined)

    expect([...stores.keys()]).toHaveLength(1)
  })
})

describe('a source whose file is not in the store it was meant to be read from', () => {
  it('is a failed step rather than an empty document quietly indexed under its name', async () => {
    // Nothing where the pathname points, which the store answers with a null rather than a
    // refusal - the one way a read can come back without the bytes and without failing.
    vi.mocked(readStoredPdf).mockResolvedValue(null)

    const creation = await createSourceInNotebookOwnedBy(owner, notebookId, {
      title: 'A scanned plan',
      kind: 'PDF',
    })

    if (!creation.created) throw new Error('the source could not be created')

    await expect(deliver(1, creation.source.id)).rejects.toThrow()
    expect(everythingIndexed()).toEqual([])
  })
})

describe('a delivery for a source that is no longer there', () => {
  it('is accepted and forgotten, since there is nothing left to do about it', async () => {
    await expect(
      ingestSource({ ownerId: owner, sourceId: 'a source nobody created' }, { deliveryCount: 1 }),
    ).resolves.toBeUndefined()
    expect(vi.mocked(createFileSearchStore)).not.toHaveBeenCalled()
  })

  it('is not ingested on behalf of somebody who does not own it', async () => {
    const anotherUser = await createTestAccount('another-user', testDomain)

    await ingestSource({ ownerId: anotherUser, sourceId }, { deliveryCount: 1 })

    expect(await theSource()).toMatchObject({ status: 'PENDING' })
    expect(vi.mocked(uploadDocumentToFileSearchStore)).not.toHaveBeenCalled()
  })
})

describe('a source already recorded as ready', () => {
  it('is left exactly as it is, whatever the store holds', async () => {
    await recordSourceIndexed(owner, sourceId, 'fileSearchStores/elsewhere/documents/already')

    await deliver(2)

    expect(vi.mocked(uploadDocumentToFileSearchStore)).not.toHaveBeenCalled()
    expect(await theSource()).toMatchObject({
      status: 'READY',
      geminiDocumentName: 'fileSearchStores/elsewhere/documents/already',
    })
  })
})

describe('a source deleted while the consumer was working on it', () => {
  it('leaves nothing indexed behind, its own deletion having looked before this landed', async () => {
    // The deletion looks in the store, finds nothing there yet, and takes the row - all in the
    // moment between this upload being accepted and the document appearing under it.
    vi.mocked(uploadDocumentToFileSearchStore).mockImplementationOnce(async (storeName, document) => {
      await uploadIntoTheStore(storeName, document)
      await deleteSourceOwnedBy(owner, sourceId)
    })

    await deliver()

    expect(everythingIndexed()).toEqual([])
  })

  it('is not resurrected as a row, the source having been deleted for good', async () => {
    vi.mocked(uploadDocumentToFileSearchStore).mockImplementationOnce(async (storeName, document) => {
      await uploadIntoTheStore(storeName, document)
      await deleteSourceOwnedBy(owner, sourceId)
    })

    await deliver()

    expect(await theSource()).toBeNull()
  })
})
