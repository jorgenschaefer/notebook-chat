import { countAttemptInWindow, forgiveAttemptInWindow } from './rateLimitStore'

/** How many attempts one subject may make against one scope before it is refused, and for how long. */
export interface RateLimit {
  /** What is being counted, held on every counter row so scopes never share a subject's count. */
  scope: string
  attempts: number
  windowMs: number
}

export interface CountedAttempt {
  withinLimit: boolean
  /** When the window holding this attempt ends and the subject may try again. */
  resetsAt: Date
  retryAfterSeconds: number
  /** The counter this attempt was counted against, so that giving it back cannot miss. */
  countedAgainst: { scope: string; subject: string; windowStart: Date }
}

/**
 * Counts an attempt and says whether it may go ahead.
 *
 * Counting comes first, and the answer is derived from the count the database returned, so that
 * attempts arriving together are bound by the limit as tightly as attempts arriving one after
 * another: a check made before the count would let every request in a burst read the same
 * pre-burst total and proceed. The cost is that an attempt which turns out not to deserve
 * counting has to be forgiven afterwards.
 */
export async function countAttemptAgainstRateLimit(
  limit: RateLimit,
  subject: string,
): Promise<CountedAttempt> {
  const windowStart = startOfWindow(limit)
  const attempts = await countAttemptInWindow(limit.scope, subject, windowStart)
  const resetsAt = new Date(windowStart.getTime() + limit.windowMs)

  return {
    withinLimit: attempts <= limit.attempts,
    resetsAt,
    retryAfterSeconds: Math.ceil((resetsAt.getTime() - Date.now()) / 1000),
    countedAgainst: { scope: limit.scope, subject, windowStart },
  }
}

/**
 * Takes back an attempt that was counted before it was known not to be one the limit is about.
 *
 * It is given the attempt rather than the limit and subject, because time passes between the two
 * calls - a password verification, in the case this exists for - and a window worked out again
 * here could be the next one, leaving the attempt counted for the rest of its own window and
 * taking one off a window belonging to somebody else.
 */
export async function forgiveCountedAttempt({ countedAgainst }: CountedAttempt): Promise<void> {
  await forgiveAttemptInWindow(
    countedAgainst.scope,
    countedAgainst.subject,
    countedAgainst.windowStart,
  )
}

/**
 * Fixed windows aligned to the epoch rather than to the first attempt: two requests arriving at
 * once agree on which row to count against without reading anything first. The cost is that a
 * subject which spends its attempts at the very end of one window may spend as many again at the
 * start of the next, so a limit of ten bounds a burst at twenty across a window boundary.
 */
function startOfWindow(limit: RateLimit): Date {
  return new Date(Math.floor(Date.now() / limit.windowMs) * limit.windowMs)
}
