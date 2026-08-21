import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteStoredPdf } from '@/lib/blob/uploadedPdfStore'
import {
  deleteDocumentFromFileSearchStore,
  findDocumentsDisplayedAs,
  type IndexedDocument,
} from '@/lib/gemini/fileSearchStore'
import {
  claimFileSearchStoreForNotebook,
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  deleteSourceOwnedBy,
  getConversationInNotebookOwnedBy,
  getSourcesInNotebookOwnedBy,
  recordAnsweredQuestionInNotebookOwnedBy,
  recordSourceIndexed,
  recordSourceIngestionFailed,
} from '@/lib/notebooks/notebookStore'
import { deleteSourceFromNotebook } from '@/lib/sources/deleteSourceFromNotebook'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'
import { createTestAccount, removeTestAccounts } from './testAccounts'

vi.mock('@/lib/blob/uploadedPdfStore', () => ({ deleteStoredPdf: vi.fn() }))
vi.mock('@/lib/gemini/fileSearchStore', () => ({
  findDocumentsDisplayedAs: vi.fn(),
  deleteDocumentFromFileSearchStore: vi.fn(),
}))

/** A document as the pretend store holds it: what it is called there, and what it is called by. */
interface StoredDocument extends IndexedDocument {
  displayName: string
}

/**
 * A stand-in for Gemini's File Search: enough of a store to be asked what it holds under a name
 * and to lose a document when one is deleted.
 */
const stores = new Map<string, StoredDocument[]>()

/** A stand-in for the Blob store: the pathnames something is actually stored at. */
const storedFiles = new Set<string>()

function pretendTheStoresWork(): void {
  vi.mocked(findDocumentsDisplayedAs).mockImplementation(async (storeName, displayName) =>
    (stores.get(storeName) ?? []).filter((document) => document.displayName === displayName),
  )

  vi.mocked(deleteDocumentFromFileSearchStore).mockImplementation(async (documentName) => {
    for (const documents of stores.values()) {
      const at = documents.findIndex((document) => document.name === documentName)

      if (at >= 0) documents.splice(at, 1)
    }
  })

  // A pathname with nothing behind it is already in the state asked for, which is what the store
  // itself does with one.
  vi.mocked(deleteStoredPdf).mockImplementation(async (pathname) => {
    storedFiles.delete(pathname)
  })
}

/** Every document in every store, which is how "nothing is left indexed" is counted. */
const everythingIndexed = () => [...stores.values()].flat()

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@delete-source-test.invalid'

const STORE_NAME = 'fileSearchStores/aqueducts'

let owner = ''
let notebookId = ''

async function addPastedText(title = 'Aqueduct maintenance'): Promise<string> {
  const creation = await createSourceInNotebookOwnedBy(owner, notebookId, {
    title,
    kind: 'TEXT',
    textBody: 'The arches were laid in courses.',
  })

  if (!creation.created) throw new Error('the source could not be created')

  return creation.source.id
}

/** A PDF source with its file already in the store, which is where an upload that landed leaves it. */
async function addUploadedPdf(title = 'aqueducts.pdf'): Promise<string> {
  const creation = await createSourceInNotebookOwnedBy(owner, notebookId, { title, kind: 'PDF' })

  if (!creation.created) throw new Error('the source could not be created')

  storedFiles.add(blobPathnameForSource(creation.source.id))

  return creation.source.id
}

/** A document in the notebook's store under the source's own id, as ingestion leaves one. */
function indexTheSource(sourceId: string): StoredDocument {
  const document = {
    name: `${STORE_NAME}/documents/${sourceId}`,
    state: 'STATE_ACTIVE' as const,
    displayName: sourceId,
  }
  stores.set(STORE_NAME, [...(stores.get(STORE_NAME) ?? []), document])

  return document
}

const remainingSources = () => getSourcesInNotebookOwnedBy(owner, notebookId)

beforeEach(async () => {
  stores.clear()
  storedFiles.clear()
  vi.mocked(findDocumentsDisplayedAs).mockReset()
  vi.mocked(deleteDocumentFromFileSearchStore).mockReset()
  vi.mocked(deleteStoredPdf).mockReset()
  pretendTheStoresWork()

  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  notebookId = (await createNotebookOwnedBy(owner, 'Roman aqueducts')).id
  await claimFileSearchStoreForNotebook(owner, notebookId, STORE_NAME)
})

afterEach(async () => {
  await removeTestAccounts(testDomain)
})

describe('a source deleted from the notebook holding it', () => {
  it('is taken out of that notebook’s search index, by the name it was indexed under', async () => {
    // Indexed without its document name ever being written down, which is what an attempt that
    // died between the upload and the row leaves behind - and the case going by the row's own
    // document name would walk straight past.
    const sourceId = await addPastedText()
    indexTheSource(sourceId)

    await deleteSourceFromNotebook(owner, sourceId)

    expect(everythingIndexed()).toEqual([])
  })

  it('is gone from the notebook, which is what its owner asked for', async () => {
    const sourceId = await addPastedText()
    indexTheSource(sourceId)

    await deleteSourceFromNotebook(owner, sourceId)

    expect(await remainingSources()).toEqual([])
  })

  it('goes whatever status it had reached, a failed one included', async () => {
    const sourceId = await addPastedText()
    indexTheSource(sourceId)
    await recordSourceIngestionFailed(owner, sourceId, 'We could not add this source.')

    expect(await deleteSourceFromNotebook(owner, sourceId)).toEqual({ outcome: 'deleted' })
    expect(await remainingSources()).toEqual([])
    expect(everythingIndexed()).toEqual([])
  })

  it('goes when it was ready, its document name written down and unread all the same', async () => {
    const sourceId = await addPastedText()
    const indexed = indexTheSource(sourceId)
    await recordSourceIndexed(owner, sourceId, indexed.name)

    expect(await deleteSourceFromNotebook(owner, sourceId)).toEqual({ outcome: 'deleted' })
    expect(everythingIndexed()).toEqual([])
  })

  it('leaves the citations resting on it, with the passages they were written down with', async () => {
    const sourceId = await addPastedText()
    await recordAnsweredQuestionInNotebookOwnedBy(owner, notebookId, {
      question: 'Who built them?',
      answer: 'Roman engineers.',
      citations: [
        { sourceId, pageNumber: null, citedText: 'The arches were laid in courses.', startIndex: 0, endIndex: 16 },
      ],
    })

    await deleteSourceFromNotebook(owner, sourceId)

    const answered = (await getConversationInNotebookOwnedBy(owner, notebookId))?.at(1)

    expect(answered?.citations).toMatchObject([
      { source: null, citedText: 'The arches were laid in courses.' },
    ])
  })
})

describe('an uploaded PDF deleted from the notebook holding it', () => {
  it('has its stored file removed along with everything else of it', async () => {
    const sourceId = await addUploadedPdf()
    indexTheSource(sourceId)

    await deleteSourceFromNotebook(owner, sourceId)

    expect([...storedFiles]).toEqual([])
  })
})

describe('a source the search index will not let go of', () => {
  let sourceId = ''
  let saidWhy = vi.spyOn(console, 'error')

  beforeEach(async () => {
    sourceId = await addUploadedPdf()
    indexTheSource(sourceId)
    vi.mocked(deleteDocumentFromFileSearchStore).mockRejectedValue(new Error('the store said no'))
    saidWhy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    saidWhy.mockRestore()
  })

  it('keeps its row, which is the only handle left on what is still indexed', async () => {
    await deleteSourceFromNotebook(owner, sourceId)

    expect(await remainingSources()).toMatchObject([{ id: sourceId }])
  })

  it('keeps its stored file, nothing having been removed once a step failed', async () => {
    await deleteSourceFromNotebook(owner, sourceId)

    expect([...storedFiles]).toEqual([blobPathnameForSource(sourceId)])
  })

  it('says it was not deleted, in words its owner can act on', async () => {
    const deletion = await deleteSourceFromNotebook(owner, sourceId)

    expect(deletion.outcome).toBe('notDeleted')
    expect(deletion).toMatchObject({ message: expect.stringMatching(/search index/i) })
    // Nothing of the machinery's own words: what failed is the owner's business, how is not.
    expect(deletion).not.toMatchObject({ message: expect.stringMatching(/the store said no|Error/) })
  })

  it('says why in the runtime log, which is the only place the cause survives', async () => {
    await deleteSourceFromNotebook(owner, sourceId)

    expect(saidWhy).toHaveBeenCalledWith(expect.stringContaining(sourceId), expect.any(Error))
  })
})

describe('a deletion naming a source its asker does not own', () => {
  it('is answered as one that is not there, which is all they may learn of it', async () => {
    const stranger = await createTestAccount('stranger', testDomain)
    const sourceId = await addPastedText()

    expect(await deleteSourceFromNotebook(stranger, sourceId)).toEqual({
      outcome: 'noSuchSource',
    })
  })

  it('leaves that source where it is, and its search index untouched', async () => {
    const stranger = await createTestAccount('stranger', testDomain)
    const sourceId = await addPastedText()
    const indexed = indexTheSource(sourceId)

    await deleteSourceFromNotebook(stranger, sourceId)

    expect(await remainingSources()).toMatchObject([{ id: sourceId }])
    expect(everythingIndexed()).toEqual([indexed])
  })

  it('is answered the same way for an id no source has ever carried', async () => {
    expect(await deleteSourceFromNotebook(owner, 'a source nobody has ever added')).toEqual({
      outcome: 'noSuchSource',
    })
  })
})

describe('a deletion naming no source at all', () => {
  it('takes nothing, rather than every source the asker has', async () => {
    const sourceId = await addPastedText()

    // Reached past the business logic, which would answer this as a source that is not there.
    // The write itself has to refuse it too: an id that is not there is no filter at all in the
    // query builder, so the widening this guards against happens inside the query.
    await expect(deleteSourceOwnedBy(owner, '')).rejects.toThrow()
    expect(await remainingSources()).toMatchObject([{ id: sourceId }])
  })
})

describe('a source whose upload never arrived', () => {
  it('is deleted all the same, its pathname being asked about rather than looked up first', async () => {
    const sourceId = await addUploadedPdf()
    // The browser was handed a token and never finished, so the row points at nothing.
    storedFiles.delete(blobPathnameForSource(sourceId))

    expect(await deleteSourceFromNotebook(owner, sourceId)).toEqual({ outcome: 'deleted' })
    expect(await remainingSources()).toEqual([])
    // What this pins is that nothing here asks whether the object is there before removing it.
    // That a pathname with nothing behind it is not an error is the Blob store's own doing, and
    // the thin edge over it is the one thing in this application no test can reach.
    expect(deleteStoredPdf).toHaveBeenCalledWith(blobPathnameForSource(sourceId))
  })
})

describe('a source whose stored file will not go', () => {
  let sourceId = ''
  let saidWhy = vi.spyOn(console, 'error')

  beforeEach(async () => {
    sourceId = await addUploadedPdf()
    indexTheSource(sourceId)
    vi.mocked(deleteStoredPdf).mockRejectedValue(new Error('the store said no'))
    saidWhy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    saidWhy.mockRestore()
  })

  it('keeps its row, which is what a stored file is reached through', async () => {
    await deleteSourceFromNotebook(owner, sourceId)

    expect(await remainingSources()).toMatchObject([{ id: sourceId }])
  })

  it('says so in words of its own, rather than blaming the search index', async () => {
    const deletion = await deleteSourceFromNotebook(owner, sourceId)

    expect(deletion).toMatchObject({
      outcome: 'notDeleted',
      message: expect.stringMatching(/uploaded file/i),
    })
  })
})

describe('a source in a notebook that has needed no search index yet', () => {
  let storelessNotebookId = ''
  let sourceId = ''

  beforeEach(async () => {
    // A notebook holds no store until a source of its needs one, which is the state every
    // notebook is in until its first delivery arrives.
    storelessNotebookId = (await createNotebookOwnedBy(owner, 'Roman roads')).id
    const creation = await createSourceInNotebookOwnedBy(owner, storelessNotebookId, {
      title: 'Milestones',
      kind: 'TEXT',
      textBody: 'Every mile was marked.',
    })

    if (!creation.created) throw new Error('the source could not be created')

    sourceId = creation.source.id
  })

  it('is deleted without the index being asked anything, there being none to ask', async () => {
    expect(await deleteSourceFromNotebook(owner, sourceId)).toEqual({ outcome: 'deleted' })
    expect(await getSourcesInNotebookOwnedBy(owner, storelessNotebookId)).toEqual([])
    // Asking after a store that is not there is not an empty answer, it is a refusal - which
    // would leave the one source a reader most needs to delete undeletable.
    expect(findDocumentsDisplayedAs).not.toHaveBeenCalled()
  })

  it('has no stored file looked for either, a pasted source never having had one', async () => {
    await deleteSourceFromNotebook(owner, sourceId)

    expect(deleteStoredPdf).not.toHaveBeenCalled()
  })
})

describe('a deletion reaching past the business logic', () => {
  it('takes no source of anybody else\'s, the write being filtered as every write here is', async () => {
    const stranger = await createTestAccount('stranger', testDomain)
    const sourceId = await addPastedText()

    await deleteSourceOwnedBy(stranger, sourceId)

    expect(await remainingSources()).toMatchObject([{ id: sourceId }])
  })
})
