import { beforeEach, describe, expect, it } from 'vitest'
import {
  claimFileSearchStoreForNotebook,
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  getNotebookOwnedBy,
  getNotebooksOwnedBy,
  getSourceToIngestOwnedBy,
  getSourceAwaitingItsUploadOwnedBy,
  getSourcesInNotebookOwnedBy,
  type ListedSource,
  MAXIMUM_SOURCES_PER_NOTEBOOK,
  recordSourceIndexed,
  recordSourceIngestionFailed,
  startIngestingSource,
} from '@/lib/notebooks/notebookStore'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'
import { createTestAccount, removeTestAccounts } from './testAccounts'

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@sources-test.invalid'

let owner = ''
let anotherUser = ''
let notebookId = ''

const pastedText = (title: string) => ({ title, kind: 'TEXT' as const, textBody: 'The arches …' })

/** The source itself, or a thrown refusal, for the cases that are not about being refused. */
async function addPastedText(ownerId: string, toNotebook: string, title: string): Promise<ListedSource> {
  const creation = await createSourceInNotebookOwnedBy(ownerId, toNotebook, pastedText(title))

  if (!creation.created) throw new Error(`the source was refused: ${creation.refusal}`)

  return creation.source
}

beforeEach(async () => {
  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  anotherUser = await createTestAccount('another-user', testDomain)
  notebookId = (await createNotebookOwnedBy(owner, 'Roman aqueducts')).id
})

describe('a source somebody adds to their notebook', () => {
  it('waits for a delivery that has not been attempted yet', async () => {
    const source = await addPastedText(owner, notebookId, 'Aqueduct maintenance')

    expect(source).toMatchObject({
      title: 'Aqueduct maintenance',
      kind: 'TEXT',
      status: 'PENDING',
      errorMessage: null,
    })
  })

  it('is on the list that notebook shows, in the order they were added', async () => {
    await addPastedText(owner, notebookId, 'Aqueduct maintenance')
    await addPastedText(owner, notebookId, 'Arch construction')

    const listed = await getSourcesInNotebookOwnedBy(owner, notebookId)

    expect(listed?.map((source) => source.title)).toEqual([
      'Aqueduct maintenance',
      'Arch construction',
    ])
  })

  it('carries onto that list what a reader is shown of it, and nothing else at all', async () => {
    await addPastedText(owner, notebookId, 'Aqueduct maintenance')

    const listed = await getSourcesInNotebookOwnedBy(owner, notebookId)

    // No pasted body, which would put the whole document on every row; no Blob pathname and no
    // document name, which are the store's business; and nothing else a column added later
    // brings with it. The list is what a browser is handed, so its fields are named one by one.
    expect(Object.keys(listed?.[0] ?? {}).sort()).toEqual([
      'errorMessage',
      'id',
      'kind',
      'status',
      'title',
    ])
  })

  it('leaves an empty list behind on a notebook of the reader’s that holds nothing', async () => {
    const empty = await createNotebookOwnedBy(owner, 'Roman roads')

    expect(await getSourcesInNotebookOwnedBy(owner, empty.id)).toEqual([])
  })

  it('counts towards what the notebook list shows beside its title', async () => {
    await addPastedText(owner, notebookId, 'Aqueduct maintenance')
    await addPastedText(owner, notebookId, 'Arch construction')

    expect(await getNotebooksOwnedBy(owner)).toEqual([
      { id: notebookId, title: 'Roman aqueducts', sourceCount: 2 },
    ])
  })
})

describe('a source added to a notebook that is already full', () => {
  beforeEach(async () => {
    for (let added = 0; added < MAXIMUM_SOURCES_PER_NOTEBOOK; added++) {
      await addPastedText(owner, notebookId, `Source ${added}`)
    }
  })

  it('is refused, because no amount of waiting would make room', async () => {
    expect(
      await createSourceInNotebookOwnedBy(owner, notebookId, pastedText('One too many')),
    ).toEqual({ created: false, refusal: 'notebookIsFull' })
  })

  it('leaves the notebook holding exactly what it held before', async () => {
    await createSourceInNotebookOwnedBy(owner, notebookId, pastedText('One too many'))

    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toHaveLength(
      MAXIMUM_SOURCES_PER_NOTEBOOK,
    )
  })

  it('is a limit on that notebook and not on the user, who may fill another', async () => {
    const second = await createNotebookOwnedBy(owner, 'Roman roads')

    expect(
      await createSourceInNotebookOwnedBy(owner, second.id, pastedText('Via Appia')),
    ).toMatchObject({ created: true })
  })
})

describe('two sources arriving together at a notebook with one place left', () => {
  beforeEach(async () => {
    for (let added = 0; added < MAXIMUM_SOURCES_PER_NOTEBOOK - 1; added++) {
      await addPastedText(owner, notebookId, `Source ${added}`)
    }
  })

  // Run at the same time rather than one after the other: counting and then writing is only a
  // limit if nothing can be written in between, and a test that adds them in turn never asks.
  const bothAtOnce = () =>
    Promise.all([
      createSourceInNotebookOwnedBy(owner, notebookId, pastedText('Aqueduct maintenance')),
      createSourceInNotebookOwnedBy(owner, notebookId, pastedText('Arch construction')),
    ])

  it('fill the last place once between them, rather than both taking it', async () => {
    const both = await bothAtOnce()

    expect(both.filter((creation) => creation.created)).toHaveLength(1)
  })

  it('leave the notebook holding what it is allowed to hold and no more', async () => {
    await bothAtOnce()

    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toHaveLength(
      MAXIMUM_SOURCES_PER_NOTEBOOK,
    )
  })
})

describe('a source added to somebody else’s notebook', () => {
  let theirNotebookId = ''

  beforeEach(async () => {
    theirNotebookId = (await createNotebookOwnedBy(anotherUser, 'Their notebook')).id
  })

  it('is refused as a notebook that is not there, which is all holding the id buys', async () => {
    expect(
      await createSourceInNotebookOwnedBy(owner, theirNotebookId, pastedText('Aqueducts')),
    ).toEqual({ created: false, refusal: 'noSuchNotebook' })
  })

  it('is not written under the cover of the refusal', async () => {
    await createSourceInNotebookOwnedBy(owner, theirNotebookId, pastedText('Aqueducts'))

    expect(await getSourcesInNotebookOwnedBy(anotherUser, theirNotebookId)).toEqual([])
  })
})

describe('a source belonging to somebody else', () => {
  let theirs: ListedSource
  let theirNotebookId = ''

  beforeEach(async () => {
    theirNotebookId = (await createNotebookOwnedBy(anotherUser, 'Their notebook')).id
    theirs = await addPastedText(anotherUser, theirNotebookId, 'Their source')
  })

  it('is not on my notebook’s list, nor reachable by asking for their notebook', async () => {
    // Nothing at all rather than an empty list: a notebook of somebody else's is not a notebook
    // holding no sources, and answering the two the same way would make a reader of the list
    // unable to tell a notebook that is not theirs from one they have not filled yet.
    expect(await getSourcesInNotebookOwnedBy(owner, theirNotebookId)).toBeNull()
  })

  it('is not there to be ingested on my behalf', async () => {
    expect(await getSourceToIngestOwnedBy(owner, theirs.id)).toBeNull()
  })

  it('is not moved along by anything I ask for', async () => {
    await startIngestingSource(owner, theirs.id)
    await recordSourceIndexed(owner, theirs.id, 'fileSearchStores/theirs/documents/mine')
    await recordSourceIngestionFailed(owner, theirs.id, 'Nothing happened.')

    expect(await getSourceToIngestOwnedBy(anotherUser, theirs.id)).toMatchObject({
      status: 'PENDING',
      geminiDocumentName: null,
      errorMessage: null,
    })
  })
})

describe('a source on its way into the search index', () => {
  let source: ListedSource

  beforeEach(async () => {
    source = await addPastedText(owner, notebookId, 'Aqueduct maintenance')
  })

  it('is read with what it takes to index it: the body, and the store to put it in', async () => {
    await claimFileSearchStoreForNotebook(owner, notebookId, 'fileSearchStores/aqueducts-123')

    expect(await getSourceToIngestOwnedBy(owner, source.id)).toMatchObject({
      id: source.id,
      kind: 'TEXT',
      status: 'PENDING',
      textBody: 'The arches …',
      notebook: { id: notebookId, fileSearchStoreName: 'fileSearchStores/aqueducts-123' },
    })
  })

  it('is indexing while the consumer works, which is also while the queue waits to retry', async () => {
    await startIngestingSource(owner, source.id)

    expect(await getSourceToIngestOwnedBy(owner, source.id)).toMatchObject({ status: 'INDEXING' })
  })

  it('is ready once indexed, and remembers the document that will one day delete it', async () => {
    await startIngestingSource(owner, source.id)
    await recordSourceIndexed(owner, source.id, 'fileSearchStores/aqueducts-123/documents/doc-1')

    expect(await getSourceToIngestOwnedBy(owner, source.id)).toMatchObject({
      status: 'READY',
      geminiDocumentName: 'fileSearchStores/aqueducts-123/documents/doc-1',
    })
  })

  it('is failed once the deliveries are spent, with the reason it failed for', async () => {
    await startIngestingSource(owner, source.id)
    await recordSourceIngestionFailed(owner, source.id, 'We could not index this source.')

    expect(await getSourceToIngestOwnedBy(owner, source.id)).toMatchObject({
      status: 'FAILED',
      errorMessage: 'We could not index this source.',
    })
  })

  it('shows its owner why it failed, on the list they are looking at', async () => {
    await recordSourceIngestionFailed(owner, source.id, 'We could not index this source.')

    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toMatchObject([
      { status: 'FAILED', errorMessage: 'We could not index this source.' },
    ])
  })
})

describe('a PDF source waiting for the file it was created for', () => {
  let source: ListedSource

  const addPdf = async (toNotebook = notebookId, title = 'aqueducts.pdf') => {
    const creation = await createSourceInNotebookOwnedBy(owner, toNotebook, { title, kind: 'PDF' })

    if (!creation.created) throw new Error(`the source was refused: ${creation.refusal}`)

    return creation.source
  }

  beforeEach(async () => {
    source = await addPdf()
  })

  it('is stored at a pathname derived from its own id, which the row carries', async () => {
    expect(await getSourceAwaitingItsUploadOwnedBy(owner, source.id)).toEqual({
      id: source.id,
      blobPathname: blobPathnameForSource(source.id),
    })
  })

  it('is not waiting for one any more once the queue has picked it up', async () => {
    await startIngestingSource(owner, source.id)

    expect(await getSourceAwaitingItsUploadOwnedBy(owner, source.id)).toBeNull()
  })

  it('is not a pasted-text source, which has no file coming and no pathname to store one at', async () => {
    const pasted = await addPastedText(owner, notebookId, 'Aqueduct maintenance')

    expect(await getSourceAwaitingItsUploadOwnedBy(owner, pasted.id)).toBeNull()
  })

  it('is not there for anybody but its owner, however well they know its id', async () => {
    expect(await getSourceAwaitingItsUploadOwnedBy(anotherUser, source.id)).toBeNull()
  })

  it('is ingested from the object stored under it, which the consumer is told where to find', async () => {
    expect(await getSourceToIngestOwnedBy(owner, source.id)).toMatchObject({
      kind: 'PDF',
      textBody: null,
      blobPathname: blobPathnameForSource(source.id),
    })
  })
})

describe('the File Search store a notebook is given', () => {
  it('is the one it is claimed with, when the notebook had none', async () => {
    const claimed = await claimFileSearchStoreForNotebook(owner, notebookId, 'fileSearchStores/a')

    expect(claimed).toBe('fileSearchStores/a')
    expect((await getNotebookOwnedBy(owner, notebookId))?.fileSearchStoreName).toBe(
      'fileSearchStores/a',
    )
  })

  it('is the one already there, when a second claim arrives too late', async () => {
    await claimFileSearchStoreForNotebook(owner, notebookId, 'fileSearchStores/a')

    const claimed = await claimFileSearchStoreForNotebook(owner, notebookId, 'fileSearchStores/b')

    expect(claimed).toBe('fileSearchStores/a')
  })

  it('is not claimable on a notebook belonging to somebody else', async () => {
    const theirs = await createNotebookOwnedBy(anotherUser, 'Their notebook')

    await expect(
      claimFileSearchStoreForNotebook(owner, theirs.id, 'fileSearchStores/mine'),
    ).rejects.toThrow()
    expect((await getNotebookOwnedBy(anotherUser, theirs.id))?.fileSearchStoreName).toBeNull()
  })
})
