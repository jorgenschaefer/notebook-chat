import { readStoredPdf } from '@/lib/blob/uploadedPdfStore'
import {
  createFileSearchStore,
  deleteFileSearchStore,
  uploadDocumentToFileSearchStore,
} from '@/lib/gemini/fileSearchStore'
import {
  claimFileSearchStoreForNotebook,
  getSourceToIngestOwnedBy,
  recordSourceIndexed,
  recordSourceIngestionFailed,
  startIngestingSource,
  type SourceToIngest,
} from '@/lib/notebooks/notebookStore'
import { removeSourceFromFileSearchStore } from '@/lib/sources/removeSourceFromFileSearchStore'
import { awaitIndexedDocument } from './indexedDocument'
import type { IngestionMessage } from './ingestionQueue'

/**
 * How many times one source is ingested before it is given up on. The queue has no attempt limit
 * of its own - it redelivers until the message expires - so *exhausted* is a judgement made here,
 * and acknowledging the message rather than throwing is what stops the next delivery.
 */
export const DELIVERIES_BEFORE_INGESTION_IS_ABANDONED = 5

/** What the queue knows about this delivery that the message itself does not carry. */
export interface IngestionDelivery {
  deliveryCount: number
}

/** The steps ingestion goes through, and what it means to a reader when one of them fails. */
const INGESTION_STEPS = {
  readingTheUpload: 'the uploaded file could not be read back from storage',
  makingTheStore: 'the search index for this notebook could not be created',
  clearingAnEarlierAttempt: 'an earlier copy of this source could not be cleared from the search index',
  uploading: 'this source could not be sent to the search index',
  indexing: 'the search index could not finish reading this source',
} as const

type IngestionStep = keyof typeof INGESTION_STEPS

/**
 * Gets one source into its notebook's File Search store and makes it questionable.
 *
 * Delivery is at-least-once, so arriving twice for one source is ordinary rather than an error,
 * and the whole of the answer to it is here: a source already recorded as indexed is left alone,
 * and any other is cleared out of the store and uploaded afresh. That covers the case a recorded
 * document name would miss - an attempt that uploaded and then died before it could write the
 * row - and it is also what leaves no document the store gave up on behind.
 *
 * Returning is what acknowledges the message; throwing is what asks for it again. So every
 * failure is thrown back until the deliveries are spent, and the last one is written down and
 * swallowed instead, because a message thrown back forever is a source that never settles.
 */
export async function ingestSource(
  { ownerId, sourceId }: IngestionMessage,
  delivery: IngestionDelivery,
): Promise<void> {
  const source = await getSourceToIngestOwnedBy(ownerId, sourceId)

  // The source, its notebook or its owner is gone. There is nothing left to ingest and nothing
  // to record it against, so the message has been dealt with as far as it can be.
  if (!source) {
    return
  }

  if (source.status === 'READY' && source.geminiDocumentName) {
    return
  }

  await startIngestingSource(ownerId, sourceId)

  // Remembered for the catch below, which has to know where this attempt was putting things: the
  // step it failed on does not say, and everything from the upload onwards leaves what it left
  // in one store.
  let indexedInto: string | undefined

  try {
    // Read before anything is made or cleared: a file that is not there to be indexed is a
    // failure that should cost this notebook nothing, least of all a store it did not have.
    const contents = await contentsOf(source)

    const storeName = await during('makingTheStore', () =>
      fileSearchStoreForNotebook(ownerId, source.notebook),
    )

    indexedInto = storeName

    await during('clearingAnEarlierAttempt', () =>
      removeSourceFromFileSearchStore(storeName, sourceId),
    )

    await during('uploading', () =>
      uploadDocumentToFileSearchStore(storeName, { displayName: sourceId, contents }),
    )

    const documentName = await during('indexing', () => awaitIndexedDocument(storeName, sourceId))

    if (!(await recordSourceIndexed(ownerId, sourceId, documentName))) {
      await discardTheDocumentOfADeletedSource(storeName, sourceId)
    }
  } catch (failure) {
    if (delivery.deliveryCount < DELIVERIES_BEFORE_INGESTION_IS_ABANDONED) {
      throw failure
    }

    await giveUpOnSource(ownerId, sourceId, indexedInto, failure)
  }
}

/**
 * Takes back out what this delivery indexed for a source that has since been deleted.
 *
 * A deletion removes what the store holds and then the row, so one that ran while this delivery
 * was working looked in the store before this upload put anything there - and the row it took
 * away is the only thing that would ever have pointed at the document. Nobody else will find it,
 * and the retrieval it would go on grounding answers with is exactly what the reader deleted the
 * source to stop.
 *
 * Its own failure is swallowed because there is nothing left to report it against: the source is
 * gone, so there is no row to mark and nothing a redelivery could do but find the source gone
 * again. The price is a document nobody will reach, which is why it is said out loud.
 */
const discardTheDocumentOfADeletedSource = (storeName: string, sourceId: string) =>
  removeSourceFromFileSearchStore(storeName, sourceId).catch((refusal: unknown) => {
    console.warn(`the search index kept what it held of the deleted source ${sourceId}`, refusal)
  })

/**
 * Writes off a source whose deliveries are spent, which is the one path that ends without the
 * failure being thrown back - so it is also the only chance to clear the store and the only
 * place the cause is ever written down.
 */
async function giveUpOnSource(
  ownerId: string,
  sourceId: string,
  indexedInto: string | undefined,
  failure: unknown,
): Promise<void> {
  // What the owner is shown is composed from the step; what an operator needs is the cause
  // underneath it, which nothing else on this path records.
  console.error(`ingesting the source ${sourceId} was given up on`, failure)

  if (indexedInto) {
    // Swallowed rather than thrown: throwing would ask for the message again, which is exactly
    // what a spent delivery must not do, and it would trade a document nobody can see for a
    // source stuck at `INDEXING` for good.
    await removeSourceFromFileSearchStore(indexedInto, sourceId).catch((refusal: unknown) => {
      console.warn(`the search index kept what it held of the source ${sourceId}`, refusal)
    })
  }

  await recordSourceIngestionFailed(ownerId, sourceId, whyItWasGivenUpOn(failure))
}

/**
 * The store this notebook's sources are indexed into, made if it has none yet.
 *
 * Gemini assigns the store's name, so a consumer cannot ask whether the notebook needs one and
 * create it under a known name in the same breath: two deliveries finding the column null both
 * create, and the one whose claim comes second deletes what it made and uses what it was told.
 * A conditional update rather than a lock, so no database transaction is held open across the
 * call that made the store.
 */
async function fileSearchStoreForNotebook(
  ownerId: string,
  notebook: SourceToIngest['notebook'],
): Promise<string> {
  if (notebook.fileSearchStoreName) {
    return notebook.fileSearchStoreName
  }

  const created = await createFileSearchStore(notebook.id)
  const claimed = await claimFileSearchStoreForNotebook(ownerId, notebook.id, created).catch(
    (refusal: unknown) => {
      // Left where it is rather than deleted. A claim that failed may still have been made: a
      // connection lost on the way back looks exactly like a row that was never written, and
      // deleting a store the notebook has just started pointing at would break that notebook for
      // every source it will ever hold. An empty store nobody reaches is the cheaper mistake, and
      // it is said out loud so it is a known one.
      console.warn(`the File Search store ${created} was left behind`, refusal)

      throw refusal
    },
  )

  if (claimed !== created) {
    await discardFileSearchStore(created)
  }

  return claimed
}

/**
 * Throws away a store this delivery made and then turned out not to need - it lost the race to
 * claim one, or the notebook stopped existing while it was being made.
 *
 * Its own failure is swallowed because the store is tidying rather than anything the source
 * depends on: the source has a perfectly good store to be indexed into either way, and giving up
 * the whole ingestion over the one it is throwing away would report that the search index could
 * not be created - which by then is untrue twice over. The price is a store nobody will reach
 * again, which is why it is said out loud rather than only counted against the project's quota.
 */
const discardFileSearchStore = (storeName: string) =>
  deleteFileSearchStore(storeName).catch((refusal: unknown) => {
    console.warn(`the File Search store ${storeName} was left behind`, refusal)
  })

/**
 * What is uploaded: for a pasted source the body kept on the row, and for an uploaded one the
 * file itself, read back from the store it was written to. The bytes of a PDF live in exactly
 * one place this application can reach, and this is the only thing that reaches it.
 */
async function contentsOf(source: SourceToIngest): Promise<Blob> {
  if (source.kind === 'TEXT') {
    if (source.textBody === null) {
      throw new Error(`the TEXT source ${source.id} carries nothing to index`)
    }

    return new Blob([source.textBody], { type: 'text/plain' })
  }

  const { blobPathname } = source

  if (!blobPathname) {
    throw new Error(`the PDF source ${source.id} was never given anywhere to store a file`)
  }

  return during('readingTheUpload', async () => {
    const stored = await readStoredPdf(blobPathname)

    if (!stored) {
      throw new Error(`nothing is stored at ${blobPathname} for the source ${source.id}`)
    }

    return stored
  })
}

class IngestionStepFailed extends Error {
  constructor(
    readonly step: IngestionStep,
    options: ErrorOptions,
  ) {
    super(`ingestion failed: ${INGESTION_STEPS[step]}`, options)
    this.name = 'IngestionStepFailed'
  }
}

/**
 * Runs one step, and remembers which one it was if it fails. A document the store gave up on
 * carries no message, code or reason of its own, so the step is the only thing there is to tell
 * anybody afterwards.
 */
async function during<T>(step: IngestionStep, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (cause) {
    // Kept as the cause so that what actually went wrong survives - thrown back at the queue,
    // which logs it, on every delivery but the last, and written to the log by the last one -
    // while what reaches the reader is composed from the step alone.
    throw new IngestionStepFailed(step, { cause })
  }
}

/** Composed from the step, and safe to show: nothing of the machinery's own words is in it. */
function whyItWasGivenUpOn(failure: unknown): string {
  const gaveUp = `We could not add this source after ${DELIVERIES_BEFORE_INGESTION_IS_ABANDONED} attempts`

  if (!(failure instanceof IngestionStepFailed)) {
    return `${gaveUp}.`
  }

  return `${gaveUp}: ${INGESTION_STEPS[failure.step]}.`
}
