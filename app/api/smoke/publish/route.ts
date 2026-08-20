import { sendSmokeMessage } from '@/lib/smoke/smokeQueue'

/**
 * Deliberately unauthenticated, and deliberately short-lived. It exists so that the queue
 * round-trip can be provoked against the deployed application before there is any sign-in to
 * authenticate against; it publishes a payload nobody can influence and reads nothing. It is
 * removed once a topic carrying real work exists, and it is not a pattern to copy.
 */
export async function POST(): Promise<Response> {
  const publishedAt = new Date().toISOString()
  const { messageId } = await sendSmokeMessage({ publishedAt })

  return Response.json({ messageId, publishedAt }, { status: 202 })
}
