import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteStoredPdf } from '@/lib/blob/uploadedPdfStore'
import { deleteFileSearchStore } from '@/lib/gemini/fileSearchStore'
import { deleteNotebook } from '@/lib/notebooks/deleteNotebook'
import {
  claimFileSearchStoreForNotebook,
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  deleteNotebookOwnedBy,
  getNotebooksOwnedBy,
  recordAnsweredQuestionInNotebookOwnedBy,
} from '@/lib/notebooks/notebookStore'
import { prisma } from '@/lib/db/prismaClient'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'
import { createTestAccount, removeTestAccounts } from './testAccounts'

vi.mock('@/lib/blob/uploadedPdfStore', () => ({ deleteStoredPdf: vi.fn() }))
vi.mock('@/lib/gemini/fileSearchStore', () => ({ deleteFileSearchStore: vi.fn() }))

/** A stand-in for Gemini's File Search: the stores that exist, by the names they go by. */
const stores = new Set<string>()

/** A stand-in for the Blob store: the pathnames something is actually stored at. */
const storedFiles = new Set<string>()

function pretendTheStoresWork(): void {
  vi.mocked(deleteFileSearchStore).mockImplementation(async (storeName) => {
    stores.delete(storeName)
  })

  // A pathname with nothing behind it is already in the state asked for, which is what the store
  // itself does with one.
  vi.mocked(deleteStoredPdf).mockImplementation(async (pathname) => {
    storedFiles.delete(pathname)
  })
}

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@delete-notebook-test.invalid'

const STORE_NAME = 'fileSearchStores/aqueducts'
const OTHER_STORE_NAME = 'fileSearchStores/roads'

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

/** A PDF source with its file already stored, which is where an upload that landed leaves one. */
async function addUploadedPdf(title = 'aqueducts.pdf'): Promise<string> {
  const creation = await createSourceInNotebookOwnedBy(owner, notebookId, { title, kind: 'PDF' })

  if (!creation.created) throw new Error('the source could not be created')

  storedFiles.add(blobPathnameForSource(creation.source.id))

  return creation.source.id
}

const remainingNotebooks = () => getNotebooksOwnedBy(owner)

/**
 * How many of these very rows are left, counted by id rather than through the owner-scoped
 * module: once the notebook is gone every read through it answers with nothing whether the rows
 * beneath went with it or were orphaned, and orphaned is the failure being looked for.
 */
const rowsLeftOf = async (sourceId: string, messageIds: string[]) => ({
  sources: await prisma.source.count({ where: { id: sourceId } }),
  messages: await prisma.message.count({ where: { id: { in: messageIds } } }),
  citations: await prisma.citation.count({ where: { messageId: { in: messageIds } } }),
})

beforeEach(async () => {
  stores.clear()
  storedFiles.clear()
  vi.mocked(deleteFileSearchStore).mockReset()
  vi.mocked(deleteStoredPdf).mockReset()
  pretendTheStoresWork()

  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  notebookId = (await createNotebookOwnedBy(owner, 'Roman aqueducts')).id
  stores.add(STORE_NAME)
  await claimFileSearchStoreForNotebook(owner, notebookId, STORE_NAME)
})

afterEach(async () => {
  await removeTestAccounts(testDomain)
})

describe('a notebook deleted by its owner', () => {
  it('is gone from their list, which is what they asked for', async () => {
    await addPastedText()

    expect(await deleteNotebook(owner, notebookId)).toEqual({ outcome: 'deleted' })
    expect(await remainingNotebooks()).toEqual([])
  })

  it('takes the search index it owned with it, so nothing indexed of it survives', async () => {
    await addPastedText()

    await deleteNotebook(owner, notebookId)

    expect([...stores]).toEqual([])
  })
})

describe('the uploaded PDFs a deleted notebook held', () => {
  it('have their stored files removed, one for each source the notebook carried', async () => {
    await addUploadedPdf('aqueducts.pdf')
    await addUploadedPdf('arches.pdf')
    await addPastedText()

    await deleteNotebook(owner, notebookId)

    expect([...storedFiles]).toEqual([])
  })
})

describe('a notebook whose search index will not go', () => {
  let saidWhy = vi.spyOn(console, 'error')

  beforeEach(async () => {
    await addUploadedPdf()
    vi.mocked(deleteFileSearchStore).mockRejectedValue(new Error('the store said no'))
    saidWhy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    saidWhy.mockRestore()
  })

  it('keeps its row, which is the only handle left on what is still indexed', async () => {
    await deleteNotebook(owner, notebookId)

    expect(await remainingNotebooks()).toMatchObject([{ id: notebookId }])
  })

  it('says it was not deleted, in words its owner can act on', async () => {
    const deletion = await deleteNotebook(owner, notebookId)

    expect(deletion).toMatchObject({
      outcome: 'notDeleted',
      message: expect.stringMatching(/search index/i),
    })
    // Nothing of the machinery's own words: what failed is the owner's business, how is not.
    expect(deletion).not.toMatchObject({
      message: expect.stringMatching(/the store said no|Error/),
    })
  })

  it('says why in the runtime log, which is the only place the cause survives', async () => {
    await deleteNotebook(owner, notebookId)

    expect(saidWhy).toHaveBeenCalledWith(expect.stringContaining(notebookId), expect.any(Error))
  })
})

describe('a notebook holding a stored file that will not go', () => {
  let saidWhy = vi.spyOn(console, 'error')

  beforeEach(async () => {
    await addUploadedPdf()
    vi.mocked(deleteStoredPdf).mockRejectedValue(new Error('the store said no'))
    saidWhy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    saidWhy.mockRestore()
  })

  it('keeps its row, which is what a stored file is reached through', async () => {
    await deleteNotebook(owner, notebookId)

    expect(await remainingNotebooks()).toMatchObject([{ id: notebookId }])
  })

  it('keeps its search index too, nothing else being removed once a step failed', async () => {
    await deleteNotebook(owner, notebookId)

    expect([...stores]).toEqual([STORE_NAME])
  })

  it('says so in words of its own, rather than blaming the search index', async () => {
    const deletion = await deleteNotebook(owner, notebookId)

    expect(deletion).toMatchObject({
      outcome: 'notDeleted',
      message: expect.stringMatching(/file/i),
    })
    expect(deletion).not.toMatchObject({ message: expect.stringMatching(/search index/i) })
  })
})

describe('everything a deleted notebook held', () => {
  it('goes with it: its sources, its conversation, and the citations on that conversation', async () => {
    const sourceId = await addPastedText()
    const exchange = await recordAnsweredQuestionInNotebookOwnedBy(owner, notebookId, {
      question: 'Who built them?',
      answer: 'Roman engineers.',
      citations: [
        {
          sourceId,
          pageNumber: null,
          citedText: 'The arches were laid in courses.',
          startIndex: 0,
          endIndex: 16,
        },
      ],
    })
    const messageIds = (exchange ?? []).map(({ id }) => id)

    // What the deletion is about to take, without which counting to nothing afterwards would
    // prove nothing at all.
    expect(await rowsLeftOf(sourceId, messageIds)).toEqual({
      sources: 1,
      messages: 2,
      citations: 1,
    })

    await deleteNotebook(owner, notebookId)

    expect(await rowsLeftOf(sourceId, messageIds)).toEqual({
      sources: 0,
      messages: 0,
      citations: 0,
    })
  })

  it('goes without anything of another notebook going with it', async () => {
    await addUploadedPdf()
    const otherNotebookId = (await createNotebookOwnedBy(owner, 'Roman roads')).id
    stores.add(OTHER_STORE_NAME)
    await claimFileSearchStoreForNotebook(owner, otherNotebookId, OTHER_STORE_NAME)
    const kept = await createSourceInNotebookOwnedBy(owner, otherNotebookId, {
      title: 'milestones.pdf',
      kind: 'PDF',
    })

    if (!kept.created) throw new Error('the source could not be created')

    storedFiles.add(blobPathnameForSource(kept.source.id))

    await deleteNotebook(owner, notebookId)

    expect(await remainingNotebooks()).toMatchObject([{ id: otherNotebookId }])
    expect([...stores]).toEqual([OTHER_STORE_NAME])
    expect([...storedFiles]).toEqual([blobPathnameForSource(kept.source.id)])
  })
})

describe('a notebook that has needed no search index yet', () => {
  let storelessNotebookId = ''

  beforeEach(async () => {
    // A notebook holds no index until a source of its needs one, which is the state every
    // notebook is in until its first delivery arrives - and the state an empty one never leaves.
    storelessNotebookId = (await createNotebookOwnedBy(owner, 'Roman roads')).id
  })

  it('is deleted without the index being asked anything, there being none to ask', async () => {
    expect(await deleteNotebook(owner, storelessNotebookId)).toEqual({ outcome: 'deleted' })
    expect(await remainingNotebooks()).toMatchObject([{ id: notebookId }])
    // Asking after an index that is not there is not an empty answer, it is a refusal - which
    // would leave an empty notebook, the commonest one to be rid of, undeletable.
    expect(deleteFileSearchStore).not.toHaveBeenCalled()
  })

  it('has no stored file looked for either, holding no source that could have one', async () => {
    await deleteNotebook(owner, storelessNotebookId)

    expect(deleteStoredPdf).not.toHaveBeenCalled()
  })
})

describe('a deletion naming a notebook its asker does not own', () => {
  it('is answered as one that is not there, which is all they may learn of it', async () => {
    const stranger = await createTestAccount('stranger', testDomain)

    expect(await deleteNotebook(stranger, notebookId)).toEqual({ outcome: 'noSuchNotebook' })
  })

  it('leaves that notebook where it is, with its index and its files untouched', async () => {
    const stranger = await createTestAccount('stranger', testDomain)
    await addUploadedPdf()

    await deleteNotebook(stranger, notebookId)

    expect(await remainingNotebooks()).toMatchObject([{ id: notebookId }])
    expect([...stores]).toEqual([STORE_NAME])
    expect(storedFiles.size).toBe(1)
  })

  it('is answered the same way for an id no notebook has ever carried', async () => {
    expect(await deleteNotebook(owner, 'a notebook nobody has ever created')).toEqual({
      outcome: 'noSuchNotebook',
    })
  })
})

describe('a deletion reaching past the business logic', () => {
  it('takes no notebook of anybody else’s, the write being filtered as every write here is', async () => {
    const stranger = await createTestAccount('stranger', testDomain)

    await deleteNotebookOwnedBy(stranger, notebookId)

    expect(await remainingNotebooks()).toMatchObject([{ id: notebookId }])
  })

  it('takes nothing at all when it names no notebook, rather than every notebook the asker has', async () => {
    // The write itself has to refuse it: an id that is not there is no filter at all in the
    // query builder, so the widening this guards against happens inside the query.
    await expect(deleteNotebookOwnedBy(owner, '')).rejects.toThrow()
    expect(await remainingNotebooks()).toMatchObject([{ id: notebookId }])
  })
})

