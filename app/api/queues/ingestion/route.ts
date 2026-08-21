import { handleCallback } from '@vercel/queue'
import { ingestSource } from '@/lib/ingestion/ingestSource'
import type { IngestionMessage } from '@/lib/ingestion/ingestionQueue'

/**
 * The one consumer ingestion runs through. It has no public URL: a queue trigger makes the
 * function reachable only by the queue infrastructure, which is why it authenticates nobody.
 *
 * Returning acknowledges the delivery and throwing asks for another, so what decides between
 * them is the consumer's business rather than this file's.
 */
export const POST = handleCallback<IngestionMessage>(ingestSource)
