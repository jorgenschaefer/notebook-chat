import { createSession, deleteSessionByTokenHash, getSessionByTokenHash } from './sessionStore'
import { createSessionToken, hashSessionToken } from './sessionToken'

/**
 * How long a session lasts from the moment it is issued. The lifetime is absolute: presenting a
 * session does not renew it, so there is no write on the read path and no sliding window to
 * reason about, and a stolen token dies on a date fixed before it was stolen.
 */
export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000

export async function issueSession(userId: string): Promise<string> {
  const { token, tokenHash } = createSessionToken()

  await createSession({
    userId,
    tokenHash,
    expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
  })

  return token
}

export async function getUserIdForSessionToken(token: string): Promise<string | null> {
  const session = await getSessionByTokenHash(hashSessionToken(token))

  if (!session || session.expiresAt.getTime() <= Date.now()) {
    return null
  }

  return session.userId
}

export async function revokeSession(token: string): Promise<void> {
  await deleteSessionByTokenHash(hashSessionToken(token))
}
