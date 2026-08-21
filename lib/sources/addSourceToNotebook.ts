/**
 * @file What every source addition has in common, whichever kind is being added: the day's
 * allowance, the notebook's room for it, and the row that is written when there is both. What
 * happens afterwards differs - a pasted body is ready to be indexed the moment it is stored, and
 * a PDF has yet to be uploaded - so that part belongs to whoever is adding, not here.
 */
import { createSourceInNotebookOwnedBy, type SourceDraft } from '@/lib/notebooks/notebookStore'
import {
  countAttemptAgainstRateLimit,
  forgiveCountedAttempt,
  type RateLimit,
} from '@/lib/rateLimit/rateLimit'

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
 * Adds a source to a notebook if the day's allowance and the notebook both have room for it, and
 * says why it could not be added if either had not.
 */
export async function addSourceToNotebook(
  ownerId: string,
  notebookId: string,
  draft: SourceDraft,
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

  const creation = await createSourceInNotebookOwnedBy(ownerId, notebookId, draft)

  if (!creation.created) {
    // Nothing was added, so nothing was spent: a full notebook or a mistyped id would otherwise
    // eat the day's allowance for sources that were never created.
    await forgiveCountedAttempt(attempt)

    return creation.refusal === 'noSuchNotebook'
      ? { outcome: 'noSuchNotebook' }
      : { outcome: 'notebookIsFull' }
  }

  return { outcome: 'added', sourceId: creation.source.id }
}
