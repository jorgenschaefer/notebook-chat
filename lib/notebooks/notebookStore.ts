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

/**
 * The search index holds the source and can be questioned against it - and whether there was
 * still a source to record it against, false when it was deleted while the indexing went on.
 */
export async function recordSourceIndexed(
  ownerId: string,
  sourceId: string,
  geminiDocumentName: string,
): Promise<boolean> {
  const written = await updateSourceOwnedBy(ownerId, sourceId, {
    status: 'READY',
    geminiDocumentName,
    errorMessage: null,
  })

  return written === 1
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
 * How many rows were written, which is one or none: a source that is not this owner's, or is not
 * there at all, is left alone rather than refused, so the count is the only way a caller can tell
 * that what it was writing about has gone.
 *
 * `updateMany` rather than `update`: the owner filter reaches through the notebook, which is not
 * part of any unique key, and a source of somebody else's must be untouched rather than refused.
 */
async function updateSourceOwnedBy(
  ownerId: string,
  sourceId: string,
  written: { status: SourceStatus; geminiDocumentName?: string; errorMessage: string | null },
): Promise<number> {
  const { count } = await prisma.source.updateMany({
    where: { id: sourceId, notebook: { ownerId } },
    data: written,
  })

  return count
}

/**
 * A source on its way out, with the two places something of it is kept outside this database.
 *
 * The document name the row may carry is deliberately not among them: a source can hold a
 * document in the store while that column is still null, so what deletes the document is the
 * display name it was uploaded under, which is the source's own id.
 */
export interface SourceToDelete {
  id: string
  blobPathname: string | null
  notebook: { fileSearchStoreName: string | null }
}

/** The source a deletion names, or nothing when the id names none of this owner's. */
export async function getSourceToDeleteOwnedBy(
  ownerId: string,
  sourceId: string,
): Promise<SourceToDelete | null> {
  return prisma.source.findFirst({
    where: { id: sourceId, notebook: { ownerId } },
    select: {
      id: true,
      blobPathname: true,
      notebook: { select: { fileSearchStoreName: true } },
    },
  })
}

/**
 * Takes one source away, once whatever is kept of it outside this database is gone.
 *
 * Filtered by owner as every write here is, so a source of somebody else's is left where it is
 * rather than refused.
 */
export async function deleteSourceOwnedBy(ownerId: string, sourceId: string): Promise<void> {
  // Loudly, rather than by widening: a filter value that is not there is no filter at all in the
  // query builder, so a missing id would take every source this owner has and report a deletion.
  if (!sourceId) {
    throw new Error('a source cannot be deleted without knowing which one')
  }

  await prisma.source.deleteMany({ where: { id: sourceId, notebook: { ownerId } } })
}

/**
 * A notebook on its way out, with everywhere something of it is kept outside this database: the
 * search index it owns, and the file stored for each of its sources that has one.
 *
 * The sources are carried along rather than swept for by pathname, because the rows are the
 * record of what was ever stored: a sweep would go by how a pathname is spelled, and delete
 * whatever happened to match rather than what this notebook owns.
 */
export interface NotebookToDelete {
  id: string
  fileSearchStoreName: string | null
  sources: { id: string; blobPathname: string | null }[]
}

/** The notebook a deletion names, or nothing when the id names none of this owner's. */
export async function getNotebookToDeleteOwnedBy(
  ownerId: string,
  notebookId: string,
): Promise<NotebookToDelete | null> {
  return prisma.notebook.findFirst({
    where: { id: notebookId, ownerId },
    select: {
      id: true,
      fileSearchStoreName: true,
      sources: { select: { id: true, blobPathname: true } },
    },
  })
}

/**
 * Takes one notebook away, once whatever is kept of it outside this database is gone.
 *
 * Its sources, its conversation and the citations on that conversation go with it, by the
 * database's own doing rather than by being named here: the notebook is what they hang off, and
 * a row that outlived it would be a row nothing could ever reach.
 *
 * Filtered by owner as every write here is, so a notebook of somebody else's is left where it is
 * rather than refused.
 */
export async function deleteNotebookOwnedBy(ownerId: string, notebookId: string): Promise<void> {
  // Loudly, rather than by widening: a filter value that is not there is no filter at all in the
  // query builder, so a missing id would take every notebook this owner has and report a deletion.
  if (!notebookId) {
    throw new Error('a notebook cannot be deleted without knowing which one')
  }

  await prisma.notebook.deleteMany({ where: { id: notebookId, ownerId } })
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

/** A source's own stored text, which is the only readable copy of what was indexed from it. */
export interface StoredSourceText {
  id: string
  textBody: string
}

/**
 * The stored text of one source, or nothing when the id names none of this reader's - and
 * nothing, too, for a source that has no stored text of its own, as an uploaded PDF has not.
 *
 * Read one source at a time rather than sent along with the notebook, because a notebook may
 * hold twenty sources of two hundred thousand characters each and a reader opening one citation
 * wants one of them.
 */
export async function getSourceTextOwnedBy(
  ownerId: string,
  sourceId: string,
): Promise<StoredSourceText | null> {
  const source = await prisma.source.findFirst({
    where: { id: sourceId, notebook: { ownerId } },
    select: { id: true, textBody: true },
  })

  return source?.textBody ? { id: source.id, textBody: source.textBody } : null
}

/** Who a turn in a conversation was written by. */
export type MessageAuthor = 'USER' | 'ASSISTANT'

/** The source a citation points at, or nothing at all once that source has been deleted. */
export interface CitedSource {
  id: string
  title: string
  kind: SourceKind
}

/**
 * What one stretch of an assistant's turn was grounded in: a passage of one source, the page
 * that passage begins on when the source is a PDF, and where in the answer the stretch runs.
 *
 * The passage is the copy taken when the turn was written down, so it reads the same after its
 * source is gone. The offsets count bytes into the UTF-8 encoding of the turn's body, which is
 * how the model reported them and how a marker finds its place again.
 */
export interface Citation {
  id: string
  source: CitedSource | null
  pageNumber: number | null
  citedText: string
  startIndex: number
  endIndex: number
}

const citationColumns = {
  id: true,
  pageNumber: true,
  citedText: true,
  startIndex: true,
  endIndex: true,
  source: { select: { id: true, title: true, kind: true } },
} as const

/** The order the markers are read in: where each stretch ends, then the longer stretch first. */
const citationOrder = [
  { endIndex: 'asc' as const },
  { startIndex: 'asc' as const },
  { id: 'asc' as const },
]

/**
 * One turn of a notebook's conversation as a reader sees it, with whatever an answer was
 * grounded in hanging off it.
 *
 * This is what leaves the server when a browser asks or is answered, so its fields are named one
 * by one rather than taken from the row wholesale - and nothing a column added later brings with
 * it arrives on a reader's screen by accident.
 */
export interface ConversationTurn {
  id: string
  author: MessageAuthor
  body: string
  citations: Citation[]
}

/**
 * A turn stripped to what was said by whom, which is the whole of what goes back to the model
 * with the next question. What a reader is shown of it is no business of the model's.
 */
export type SaidTurn = Pick<ConversationTurn, 'author' | 'body'>

const saidTurnColumns = { author: true, body: true } as const

const conversationTurnColumns = {
  id: true,
  ...saidTurnColumns,
  citations: { orderBy: citationOrder, select: citationColumns },
} as const

/**
 * By the moment the exchange was written and then by who spoke, because both turns of one
 * exchange share that moment: the author is what puts the question ahead of the answer, and it
 * does so because the two are declared in that order and a Postgres enum sorts as it was declared.
 */
const conversationOrder = [{ createdAt: 'asc' as const }, { author: 'asc' as const }]

/**
 * The conversation one notebook holds, oldest turn first - or nothing at all when the notebook
 * is not this reader's.
 *
 * Read through the notebook rather than by its id, so that a notebook nobody may read is a
 * different answer from a notebook nobody has asked anything of yet.
 */
export async function getConversationInNotebookOwnedBy(
  ownerId: string,
  notebookId: string,
): Promise<ConversationTurn[] | null> {
  const notebook = await prisma.notebook.findFirst({
    where: { id: notebookId, ownerId },
    select: {
      messages: { orderBy: conversationOrder, select: conversationTurnColumns },
    },
  })

  return notebook?.messages ?? null
}

/**
 * What answering a question needs to know about the notebook it is about: the File Search store
 * the answer must come from, how many of its sources are ready to be questioned, and the
 * conversation the question is being asked at the end of.
 *
 * All three in one read, so there is one moment the notebook is looked at rather than several
 * that can disagree with each other about whether it is still there. The store name is reached
 * for through the notebook named in the request and filtered by its owner, which is what makes
 * it structurally impossible to answer out of anybody else's index.
 */
export interface NotebookToQuestion {
  fileSearchStoreName: string | null
  readySources: number
  conversation: SaidTurn[]
}

/** Nothing at all when the notebook is not this asker's, exactly as a made-up id would be. */
export async function getNotebookToQuestionOwnedBy(
  ownerId: string,
  notebookId: string,
): Promise<NotebookToQuestion | null> {
  const notebook = await prisma.notebook.findFirst({
    where: { id: notebookId, ownerId },
    select: {
      fileSearchStoreName: true,
      // Counted by the database rather than by loading the sources: what is being asked is
      // whether there is anything to answer from, not what any of it says.
      _count: { select: { sources: { where: { status: 'READY' } } } },
      // Without their citations: what goes back to the model is what was said, and a citation is
      // something a reader checks rather than something the next question is answered from.
      messages: { orderBy: conversationOrder, select: saidTurnColumns },
    },
  })

  if (!notebook) {
    return null
  }

  return {
    fileSearchStoreName: notebook.fileSearchStoreName,
    readySources: notebook._count.sources,
    conversation: notebook.messages,
  }
}

/**
 * One citation as it is written down: the source it resolves to, the passage of that source the
 * model was shown, and the stretch of the answer that passage grounds.
 */
export interface CitationToRecord {
  sourceId: string
  pageNumber: number | null
  citedText: string
  startIndex: number
  endIndex: number
}

/** An exchange as it is written down: what was asked, what came back, and what grounded it. */
export interface AnsweredQuestionToRecord {
  question: string
  answer: string
  citations: CitationToRecord[]
}

/**
 * Writes down both turns of one exchange at once, and answers with them - or with nothing when
 * the notebook is not this asker's, or has gone while the answer was being generated.
 *
 * One transaction, because the pair is the unit: an answer with no question in front of it, or a
 * question that was never answered, is a conversation nobody could read. Nothing partial can be
 * left behind, which is what buffering the whole answer rather than streaming it buys.
 *
 * Both turns are stamped with the one moment the exchange was written at, rather than with the
 * moment each was said. That is what keeps a pair a pair: two questions asked at once from two
 * tabs are answered seconds apart, and turns stamped as they were said would read back as two
 * questions followed by two answers - which is not a conversation, and is not something to hand
 * the model with the next question either. The stamp is taken here rather than left to the
 * column's default because a default is filled in per statement as each row is built, which
 * would put the two turns of one exchange milliseconds apart and let another settle between them.
 */
export async function recordAnsweredQuestionInNotebookOwnedBy(
  ownerId: string,
  notebookId: string,
  answered: AnsweredQuestionToRecord,
): Promise<ConversationTurn[] | null> {
  return prisma.$transaction(async (transaction) => {
    const notebook = await transaction.notebook.findFirst({
      where: { id: notebookId, ownerId },
      select: { id: true },
    })

    if (!notebook) {
      return null
    }

    const writtenAt = new Date()

    // Written one after the other rather than in one statement, so the order they are answered
    // in is the order they were written in rather than an order the database happened to return.
    const asked = await transaction.message.create({
      data: { notebookId, author: 'USER', body: answered.question, createdAt: writtenAt },
      select: conversationTurnColumns,
    })

    // Only citations resolving to a source of this very notebook are written. A grounding names
    // its document by a display name the model handed back, so what it resolves to is checked
    // against the notebook the answer came from rather than trusted - and a source deleted while
    // the answer was being written leaves its citation with nothing to point at, which is a
    // citation to drop rather than one to store pointing nowhere.
    const ownSources = await transaction.source.findMany({
      where: { notebookId, id: { in: answered.citations.map(({ sourceId }) => sourceId) } },
      select: { id: true },
    })
    const ownSourceIds = new Set(ownSources.map(({ id }) => id))

    const answer = await transaction.message.create({
      data: {
        notebookId,
        author: 'ASSISTANT',
        body: answered.answer,
        createdAt: writtenAt,
        citations: {
          create: answered.citations.filter(({ sourceId }) => ownSourceIds.has(sourceId)),
        },
      },
      select: conversationTurnColumns,
    })

    return [asked, answer]
  })
}

/**
 * Takes a notebook's whole conversation away, and says whether there was a notebook to take one
 * from - false when it is not this owner's, exactly as a made-up id would answer.
 *
 * This is the one removal there is for a message, and it takes the conversation at once: nothing
 * here edits a turn or lifts one out of the middle. The citations hanging off those turns go
 * with them, and the notebook's sources are no part of it - a conversation is cleared to be
 * started again from the very same sources.
 *
 * The notebook is read before anything is deleted because the delete alone cannot tell the two
 * empty outcomes apart: a notebook that is somebody else's and a conversation with nothing said
 * in it both leave no rows removed, and only one of them is a notebook that is not there.
 */
export async function clearConversationInNotebookOwnedBy(
  ownerId: string,
  notebookId: string,
): Promise<boolean> {
  // Loudly, rather than by widening: a filter value that is not there is no filter at all in the
  // query builder, so a missing id would take every message this owner has ever written down and
  // report that the clearing went well.
  if (!notebookId) {
    throw new Error('a conversation cannot be cleared without the notebook holding it')
  }

  const notebook = await prisma.notebook.findFirst({
    where: { id: notebookId, ownerId },
    select: { id: true },
  })

  if (!notebook) {
    return false
  }

  // Filtered by owner as every write here is, rather than resting on the read above having
  // happened: this module's guarantee is that no query in it reaches another user's record, and
  // it holds one query at a time rather than by way of the one before it.
  await prisma.message.deleteMany({ where: { notebookId, notebook: { ownerId } } })

  return true
}
