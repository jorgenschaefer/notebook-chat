import type { SourceStatus } from '@/lib/notebooks/notebookStore'

/**
 * Whether a source is still on its way into the search index.
 *
 * A source waiting for its first delivery and one the queue is retrying are both simply on their
 * way in - the difference between them is the queue's business. A source that is ready or failed
 * is where it will stay, so there is nothing left to watch for.
 */
export function isStillOnItsWay(status: SourceStatus): boolean {
  return status === 'PENDING' || status === 'INDEXING'
}
