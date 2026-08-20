import { prisma } from '@/lib/db/prismaClient'

/**
 * Counts one attempt and returns the window's new total.
 *
 * An upsert with an increment rather than a read followed by a write: two attempts arriving
 * together must both be counted, and the total each of them is told must be its own, which is
 * what makes the count safe to decide a limit by.
 */
export async function countAttemptInWindow(
  scope: string,
  subject: string,
  windowStart: Date,
): Promise<number> {
  const counter = await prisma.rateLimitCounter.upsert({
    where: { scope_subject_windowStart: { scope, subject, windowStart } },
    create: { scope, subject, windowStart, attempts: 1 },
    update: { attempts: { increment: 1 } },
    select: { attempts: true },
  })

  return counter.attempts
}

// `updateMany` rather than `update`: a window with nothing counted against it has no row, and
// forgiving an attempt nobody counted is not an error worth failing a request over.
export async function forgiveAttemptInWindow(
  scope: string,
  subject: string,
  windowStart: Date,
): Promise<void> {
  await prisma.rateLimitCounter.updateMany({
    where: { scope, subject, windowStart, attempts: { gt: 0 } },
    data: { attempts: { decrement: 1 } },
  })
}
