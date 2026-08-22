import { randomBytes } from 'node:crypto'
import {
  countAttemptAgainstRateLimit,
  forgiveCountedAttempt,
  type RateLimit,
} from '@/lib/rateLimit/rateLimit'
import { getUserByEmail } from '@/lib/users/userStore'
import { hashPassword, verifyPassword } from './passwordHash'
import { issueSession } from './session'

export interface Credentials {
  email: string
  password: string
}

export type SignInOutcome =
  | { outcome: 'signedIn'; token: string }
  | { outcome: 'refused' }
  | { outcome: 'rateLimited'; resetsAt: Date; retryAfterSeconds: number }

const fifteenMinutes = 15 * 60 * 1000

/**
 * Keyed by the email that was submitted rather than by an account, because a counter that
 * existed only for real accounts would make being rate-limited an answer to "does this account
 * exist".
 */
export const FAILED_SIGN_INS_PER_EMAIL: RateLimit = {
  scope: 'failedSignInsPerEmail',
  attempts: 10,
  windowMs: fifteenMinutes,
}

/** Wider than the per-email limit, since one address is a whole household or office. */
export const FAILED_SIGN_INS_PER_CLIENT_ADDRESS: RateLimit = {
  scope: 'failedSignInsPerClientAddress',
  attempts: 20,
  windowMs: fifteenMinutes,
}

export async function signIn(
  credentials: Credentials,
  clientAddress: string,
): Promise<SignInOutcome> {
  const { email } = credentials

  // Both limits are counted before either is judged, so that attempts made against an email
  // that is already locked still count against the address making them.
  const attempts = [
    await countAttemptAgainstRateLimit(FAILED_SIGN_INS_PER_EMAIL, email),
    await countAttemptAgainstRateLimit(FAILED_SIGN_INS_PER_CLIENT_ADDRESS, clientAddress),
  ]
  const overLimit = attempts.find((attempt) => !attempt.withinLimit)

  if (overLimit) {
    return {
      outcome: 'rateLimited',
      resetsAt: overLimit.resetsAt,
      retryAfterSeconds: overLimit.retryAfterSeconds,
    }
  }

  const account = await getUserByEmail(email)

  // An email with no account is verified against a decoy digest rather than returned early, so
  // that both refusals cost one argon2id verification and the response time discloses nothing.
  const granted = await verifyPassword(
    account?.passwordHash ?? (await decoyPasswordHash),
    credentials.password,
  )

  if (!account || !granted) {
    return { outcome: 'refused' }
  }

  // The attempts were counted before anyone knew this would succeed; a sign-in that works is not
  // one of the failures the limits are counting.
  for (const attempt of attempts) {
    await forgiveCountedAttempt(attempt)
  }

  return { outcome: 'signedIn', token: await issueSession(account.id) }
}

/**
 * A digest of a password nobody holds, to verify an unknown email against.
 *
 * Hashed as this module loads rather than when the first unknown email arrives, because that
 * first request would otherwise pay for the hashing on top of the verification and answer more
 * slowly than a wrong password does - which is the difference the decoy exists to erase. It is
 * hashed rather than written into the source so that the work factor stays the hashing module's
 * to tune.
 */
const decoyPasswordHash = hashPassword(randomBytes(32).toString('base64url'))

// Settled long before anything awaits it, so a failure would otherwise be an unhandled rejection
// rather than the failed sign-in it is; awaiting it still rethrows where it can be answered.
decoyPasswordHash.catch(() => undefined)
