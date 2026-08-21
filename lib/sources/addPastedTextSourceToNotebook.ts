import { publishSourceForIngestion } from '@/lib/ingestion/ingestionQueue'
import { createSourceInNotebookOwnedBy } from '@/lib/notebooks/notebookStore'
import {
  countAttemptAgainstRateLimit,
  forgiveCountedAttempt,
  type RateLimit,
} from '@/lib/rateLimit/rateLimit'
import type { PastedTextSource } from './pastedTextSource'

/**
 * How many sources one user may add in a day, whatever notebooks they go into. Every source
 * added is an upload and an indexing job paid for on the far side of an API key, which is what
 * this is a limit on - not on how much any one notebook may hold, which is a separate and
 * structural limit of its own.
 */
export const SOURCE_ADDITIONS_PER_DAY: RateLimit = {
  scope: 'sourceAddition',
  attempts: 50,
  windowMs: 24 * 60 * 60 * 1000,
}

export type SourceAddition =
  | { outcome: 'added'; sourceId: string }
  | { outcome: 'noSuchNotebook' }
  | { outcome: 'notebookIsFull' }
  | { outcome: 'rateLimited'; resetsAt: Date; retryAfterSeconds: number }

/**
 * Adds a block of pasted text to a notebook as a source, and hands it to the queue to be indexed.
 *
 * The row is written before the message is published and never the other way round: a message
 * naming a source that does not exist is a delivery the consumer can do nothing with, while a
 * source nobody published for is one its owner can see and delete. Nothing here waits for the
 * indexing - that is the queue's, and the source is `PENDING` until a delivery is attempted.
 */
export async function addPastedTextSourceToNotebook(
  ownerId: string,
  notebookId: string,
  pasted: PastedTextSource,
): Promise<SourceAddition> {
  // Counted before it is judged, so that additions arriving together are each bound by the limit
  // rather than all reading the same total from before the burst.
  const attempt = await countAttemptAgainstRateLimit(SOURCE_ADDITIONS_PER_DAY, ownerId)

  if (!attempt.withinLimit) {
    return {
      outcome: 'rateLimited',
      resetsAt: attempt.resetsAt,
      retryAfterSeconds: attempt.retryAfterSeconds,
    }
  }

  const creation = await createSourceInNotebookOwnedBy(ownerId, notebookId, {
    title: pasted.title,
    kind: 'TEXT',
    textBody: pasted.body,
  })

  if (!creation.created) {
    // Nothing was added, so nothing was spent: a full notebook or a mistyped id would otherwise
    // eat the day's allowance for sources that were never created.
    await forgiveCountedAttempt(attempt)

    return creation.refusal === 'noSuchNotebook'
      ? { outcome: 'noSuchNotebook' }
      : { outcome: 'notebookIsFull' }
  }

  await publishSourceForIngestion({ ownerId, sourceId: creation.source.id })

  return { outcome: 'added', sourceId: creation.source.id }
}
