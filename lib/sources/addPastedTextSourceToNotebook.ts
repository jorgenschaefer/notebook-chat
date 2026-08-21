import { publishSourceForIngestion } from '@/lib/ingestion/ingestionQueue'
import { addSourceToNotebook, type SourceAddition } from './addSourceToNotebook'
import type { PastedTextSource } from './pastedTextSource'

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
  const addition = await addSourceToNotebook(ownerId, notebookId, {
    title: pasted.title,
    kind: 'TEXT',
    textBody: pasted.body,
  })

  if (addition.outcome === 'added') {
    await publishSourceForIngestion({ ownerId, sourceId: addition.sourceId })
  }

  return addition
}
