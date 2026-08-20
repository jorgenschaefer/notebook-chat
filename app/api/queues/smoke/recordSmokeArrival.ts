import { SMOKE_TOPIC, type SmokeMessage } from '@/lib/smoke/smokeQueue'

export interface SmokeArrival {
  messageId: string
  deliveryCount: number
}

/**
 * The consumer has no public URL, so the only place a delivery can be observed is the runtime
 * log. This writes that observation as one greppable line.
 */
export function recordSmokeArrival(message: SmokeMessage, arrival: SmokeArrival): void {
  console.log(
    `${SMOKE_TOPIC} message arrived: messageId=${arrival.messageId}` +
      ` publishedAt=${message.publishedAt} deliveryCount=${arrival.deliveryCount}`,
  )
}
