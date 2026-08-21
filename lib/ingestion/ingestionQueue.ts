import { send } from '@vercel/queue'

/**
 * The one topic ingestion runs on, whichever kind of source is being ingested. One topic means
 * one consumer, one status machine, and one place the idempotency argument has to hold.
 */
export const INGESTION_TOPIC = 'ingestion'

/**
 * What a delivery carries: which source to ingest, and who it belongs to. The owner travels with
 * it so the consumer reads the source the way every other reader does - filtered by its owner -
 * rather than being the one place in the application that reads a record by id alone.
 */
export interface IngestionMessage {
  ownerId: string
  sourceId: string
}

/**
 * Hands a source to the queue to be ingested off the request path.
 *
 * Keyed by the source id, so a route that publishes twice for one source - a retried request, a
 * browser that sent it again - has one message delivered rather than two. The consumer is
 * idempotent regardless, because at-least-once delivery means the same message can arrive twice
 * whatever the publisher did.
 */
export async function publishSourceForIngestion(message: IngestionMessage): Promise<void> {
  await send(INGESTION_TOPIC, message, { idempotencyKey: message.sourceId })
}
