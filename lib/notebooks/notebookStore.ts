/**
 * @file The only place a notebook - or anything a notebook owns - is read from or written to the
 * database. Every function here takes the id of the user the work is being done for and filters
 * by it, so that reaching another user's record is not something a caller can do by forgetting
 * to ask for the right one. Nothing outside this module builds a query for an owned record: the
 * guarantee is worth having only while there is one place to forget it.
 */
import { prisma } from '@/lib/db/prismaClient'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'

export interface Notebook {
  id: string
  title: string
  fileSearchStoreName: string | null
  createdAt: Date
}

/** What a notebook is outside this module: its owner is the caller, so it is not carried back. */
const notebookColumns = {
  id: true,
  title: true,
  fileSearchStoreName: true,
  createdAt: true,
} as const

/** A notebook as a card on the list shows it, which is its title and how much is in it. */
export interface ListedNotebook {
  id: string
  title: string
  sourceCount: number
}

/**
 * Created with no File Search store name, which stays null until the notebook holds a source
 * that needs one, so that creating a notebook is a write to this database and nothing else.
 */
export async function createNotebookOwnedBy(ownerId: string, title: string): Promise<Notebook> {
  return prisma.notebook.create({ data: { ownerId, title }, select: notebookColumns })
}

/** Newest first, which is the order they are shown in. */
export async function getNotebooksOwnedBy(ownerId: string): Promise<ListedNotebook[]> {
  const notebooks = await prisma.notebook.findMany({
    where: { ownerId },
    orderBy: { createdAt: 'desc' },
    // Counted by the database rather than by loading the sources: a card shows how many there
    // are, and nothing on the card would have anything to do with what they say.
    select: { id: true, title: true, _count: { select: { sources: true } } },
  })

  return notebooks.map(({ id, title, _count }) => ({ id, title, sourceCount: _count.sources }))
}

/**
 * Nothing, rather than somebody else's notebook, when the id names one of theirs - and nothing,
 * rather than a refusal, so that a caller holding an id learns no more than a caller holding a
 * made-up one.
 */
export async function getNotebookOwnedBy(
  ownerId: string,
  notebookId: string,
): Promise<Notebook | null> {
  return prisma.notebook.findFirst({ where: { id: notebookId, ownerId }, select: notebookColumns })
}

/**
 * How many sources one notebook may hold. Structural rather than time-windowed: a notebook at
 * the limit refuses the next source however long its owner waits, which is why nothing here
 * offers a moment to try again.
 */
export const MAXIMUM_SOURCES_PER_NOTEBOOK = 20

export type SourceKind = 'PDF' | 'TEXT'

/**
 * `PENDING` means no delivery has been attempted yet. `INDEXING` covers both the consumer
 * working and the queue waiting to try again, so a source being retried never reads as failed.
 */
export type SourceStatus = 'PENDING' | 'INDEXING' | 'READY' | 'FAILED'

/**
 * A source as the notebook holding it shows it: what it is, how far it has got, and why it
 * stopped if it did.
 *
 * This is also what leaves the server when a browser asks how far a source has got, so its
 * fields are named one by one rather than taken from the row wholesale: no pasted body, which
 * would put a whole document on every row, no Blob pathname and no document name, which are the
 * store's business and never a reader's - and nothing a column added later brings with it.
 */
export interface ListedSource {
  id: string
  title: string
  kind: SourceKind
  status: SourceStatus
  errorMessage: string | null
}

const listedSourceColumns = {
  id: true,
  title: true,
  kind: true,
  status: true,
  errorMessage: true,
} as const

/** A source as its owner submitted it, before anything has been attempted with it. */
export interface SourceDraft {
  title: string
  kind: SourceKind
  textBody?: string | null
}

export type SourceCreation =
  | { created: true; source: ListedSource }
  | { created: false; refusal: 'noSuchNotebook' | 'notebookIsFull' }

/** A source together with the two things ingesting it needs: the body, and where to put it. */
export interface SourceToIngest {
  id: string
  kind: SourceKind
  status: SourceStatus
  textBody: string | null
  blobPathname: string | null
  geminiDocumentName: string | null
  errorMessage: string | null
  notebook: { id: string; fileSearchStoreName: string | null }
}

/**
 * Adds a source to a notebook, or says why it could not be added.
 *
 * The notebook's own row is locked for the length of the transaction before its sources are
 * counted, which is what makes the limit a limit: counting and then writing holds nothing back on
 * its own, so two additions arriving together would otherwise both read a count of nineteen and
 * both be let in. Additions to one notebook therefore queue behind each other, and additions to
 * different notebooks do not meet at all. A notebook that is not this owner's is refused as one
 * that is not there, exactly as a made-up id would be.
 */
export async function createSourceInNotebookOwnedBy(
  ownerId: string,
  notebookId: string,
  draft: SourceDraft,
): Promise<SourceCreation> {
  return prisma.$transaction(async (transaction) => {
    // The one query here written as SQL, because the lock is the point of it and there is no way
    // to ask for one through the query builder. It is filtered by owner like every other.
    const [notebook] = await transaction.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Notebook" WHERE "id" = ${notebookId} AND "ownerId" = ${ownerId} FOR UPDATE
    `

    if (!notebook) {
      return { created: false, refusal: 'noSuchNotebook' }
    }

    const held = await transaction.source.count({ where: { notebookId } })

    if (held >= MAXIMUM_SOURCES_PER_NOTEBOOK) {
      return { created: false, refusal: 'notebookIsFull' }
    }

    const source = await transaction.source.create({
      data: { notebookId, ...draft },
      select: listedSourceColumns,
    })

    if (draft.kind !== 'PDF') {
      return { created: true, source }
    }

    // Written here rather than by whoever asked for the source, and in the same transaction that
    // created the row: the pathname is derived from the row's own id, which does not exist until
    // the row does, and a PDF source without one is a source no file could ever be uploaded to.
    return {
      created: true,
      source: await transaction.source.update({
        where: { id: source.id },
        data: { blobPathname: blobPathnameForSource(source.id) },
        select: listedSourceColumns,
      }),
    }
  })
}

/**
 * The sources one notebook holds, oldest first, which is the order they were added in and the
 * order they are shown in - or nothing at all when the notebook is not this owner's.
 *
 * Read through the notebook rather than by its id, so that a notebook nobody may read is a
 * different answer from a notebook holding nothing. The two are asked apart by whoever is
 * answering for the list: one is a notebook that is not there, and the other is an empty pane.
 */
export async function getSourcesInNotebookOwnedBy(
  ownerId: string,
  notebookId: string,
): Promise<ListedSource[] | null> {
  const notebook = await prisma.notebook.findFirst({
    where: { id: notebookId, ownerId },
    select: { sources: { orderBy: { createdAt: 'asc' }, select: listedSourceColumns } },
  })

  return notebook?.sources ?? null
}

/**
 * The source an ingestion message names, or nothing when it names none of this owner's.
 *
 * The consumer is handed an owner along with the source so that this read is filtered like every
 * other one, rather than being the single place in the application that reads a source by id
 * alone.
 */
export async function getSourceToIngestOwnedBy(
  ownerId: string,
  sourceId: string,
): Promise<SourceToIngest | null> {
  return prisma.source.findFirst({
    where: { id: sourceId, notebook: { ownerId } },
    select: {
      id: true,
      kind: true,
      status: true,
      textBody: true,
      blobPathname: true,
      geminiDocumentName: true,
      errorMessage: true,
      notebook: { select: { id: true, fileSearchStoreName: true } },
    },
  })
}

/**
 * The consumer has picked the source up. It stays this way between delivery attempts too: from
 * outside, a consumer working and a queue waiting to try again are the same thing.
 */
export async function startIngestingSource(ownerId: string, sourceId: string): Promise<void> {
  await updateSourceOwnedBy(ownerId, sourceId, { status: 'INDEXING', errorMessage: null })
}

/** The search index holds the source and can be questioned against it. */
export async function recordSourceIndexed(
  ownerId: string,
  sourceId: string,
  geminiDocumentName: string,
): Promise<void> {
  await updateSourceOwnedBy(ownerId, sourceId, {
    status: 'READY',
    geminiDocumentName,
    errorMessage: null,
  })
}

/** The deliveries are spent, and the reason is what the owner is shown. */
export async function recordSourceIngestionFailed(
  ownerId: string,
  sourceId: string,
  reason: string,
): Promise<void> {
  await updateSourceOwnedBy(ownerId, sourceId, { status: 'FAILED', errorMessage: reason })
}

/**
 * Puts a File Search store on a notebook that has none, and answers with the store the notebook
 * ends up holding - which is the one already there if somebody got in first.
 *
 * A conditional update rather than a lock: the caller has just created a store on the far side
 * of an external call, and holding a database transaction open across one is what this avoids.
 * The loser is expected to delete the store it created and use the answer instead.
 */
export async function claimFileSearchStoreForNotebook(
  ownerId: string,
  notebookId: string,
  storeName: string,
): Promise<string> {
  const claim = await prisma.notebook.updateMany({
    where: { id: notebookId, ownerId, fileSearchStoreName: null },
    data: { fileSearchStoreName: storeName },
  })

  if (claim.count === 1) {
    return storeName
  }

  const notebook = await getNotebookOwnedBy(ownerId, notebookId)

  // Either the notebook is not this owner's or it is gone: both leave the caller holding a store
  // that belongs to nothing, and saying so beats answering with a name nobody will ever use.
  if (!notebook?.fileSearchStoreName) {
    throw new Error('the notebook this store was created for is no longer there to claim it')
  }

  return notebook.fileSearchStoreName
}

/**
 * `updateMany` rather than `update`: the owner filter reaches through the notebook, which is not
 * part of any unique key, and a source of somebody else's must be untouched rather than refused.
 */
async function updateSourceOwnedBy(
  ownerId: string,
  sourceId: string,
  written: { status: SourceStatus; geminiDocumentName?: string; errorMessage: string | null },
): Promise<void> {
  await prisma.source.updateMany({
    where: { id: sourceId, notebook: { ownerId } },
    data: written,
  })
}

/** A PDF source whose file has not been notified yet: where its object is expected to be. */
export interface SourceAwaitingItsUpload {
  id: string
  blobPathname: string
}

/**
 * The PDF source an upload is for, or nothing when the id names none of this owner's - and
 * nothing, either, once a delivery has been attempted for it.
 *
 * Both halves of the upload handshake ask this: the one that mints a token to write the object,
 * and the one that says the object has landed. `PENDING` is the whole of what they may act on,
 * because a source past it has been picked up by the queue and its file has been read already.
 * It does not mean the file has not landed - the source stays `PENDING` from the moment it is
 * created until a delivery is attempted - so this is not what stops a second token being minted
 * for one source. What stops that token being any use is the terms it is minted under.
 */
export async function getSourceAwaitingItsUploadOwnedBy(
  ownerId: string,
  sourceId: string,
): Promise<SourceAwaitingItsUpload | null> {
  const source = await prisma.source.findFirst({
    where: {
      id: sourceId,
      notebook: { ownerId },
      kind: 'PDF',
      status: 'PENDING',
      blobPathname: { not: null },
    },
    select: { id: true, blobPathname: true },
  })

  return source?.blobPathname ? { id: source.id, blobPathname: source.blobPathname } : null
}
