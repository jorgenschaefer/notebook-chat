import { NextResponse } from 'next/server'
import type { CountedAttempt } from './rateLimit'

/**
 * The one answer a rate-limited request gets, wherever it was refused.
 *
 * The moment the window ends is given three times over because three readers need it: the header
 * for anything retrying on its own, the timestamp for a browser that wants to render a countdown,
 * and the sentence for the person looking at the screen.
 */
export function refuseUntilTheLimitResets(
  whatWasSpent: string,
  refusal: Pick<CountedAttempt, 'resetsAt' | 'retryAfterSeconds'>,
): NextResponse {
  return NextResponse.json(
    {
      message: `${whatWasSpent} Try again after ${inWords(refusal.resetsAt)}.`,
      resetsAt: refusal.resetsAt.toISOString(),
    },
    { status: 429, headers: { 'retry-after': String(refusal.retryAfterSeconds) } },
  )
}

/**
 * In UTC, and named as such: the server has no idea what time it is where the reader is, and a
 * time with no zone on it would be read as local and be wrong by hours.
 */
function inWords(resetsAt: Date): string {
  const time = resetsAt.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  })
  const date = resetsAt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

  return `${time} UTC on ${date}`
}
