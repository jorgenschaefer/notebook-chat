import { send } from '@vercel/queue'

/**
 * A topic that carries nothing but proof that a published message comes back to a consumer.
 * It is kept apart from the topics that carry real work so that proving the round-trip never
 * involves a message a feature would act on.
 */
export const SMOKE_TOPIC = 'smoke'

export interface SmokeMessage {
  /** When the publisher accepted the request, so an arrival can be tied back to it. */
  publishedAt: string
}

export async function sendSmokeMessage(
  message: SmokeMessage,
): Promise<{ messageId: string | null }> {
  return send(SMOKE_TOPIC, message)
}
