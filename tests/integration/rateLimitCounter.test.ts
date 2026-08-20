import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/db/prismaClient'
import { countAttemptInWindow, forgiveAttemptInWindow } from '@/lib/rateLimit/rateLimitStore'

const scope = 'a scope this test owns'
const subject = 'a subject'
const window = new Date('2026-03-01T12:00:00.000Z')
const laterWindow = new Date('2026-03-01T12:15:00.000Z')

async function attemptsIn(countedWindow: Date, countedSubject = subject): Promise<number> {
  const counter = await prisma.rateLimitCounter.findUnique({
    where: {
      scope_subject_windowStart: { scope, subject: countedSubject, windowStart: countedWindow },
    },
  })

  return counter?.attempts ?? 0
}

beforeEach(async () => {
  await prisma.rateLimitCounter.deleteMany({ where: { scope } })
})

afterEach(async () => {
  await prisma.rateLimitCounter.deleteMany({ where: { scope } })
})

describe('counting an attempt', () => {
  it('opens the window at one and tells the caller the total it is part of', async () => {
    await expect(countAttemptInWindow(scope, subject, window)).resolves.toBe(1)
    await expect(countAttemptInWindow(scope, subject, window)).resolves.toBe(2)
  })

  it('gives every attempt arriving at once a total of its own, so none of them is lost', async () => {
    const totals = await Promise.all(
      Array.from({ length: 20 }, () => countAttemptInWindow(scope, subject, window)),
    )

    expect([...totals].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (unused, index) => index + 1),
    )
  })

  it('keeps a separate count per window and per subject', async () => {
    await countAttemptInWindow(scope, subject, window)
    await countAttemptInWindow(scope, subject, laterWindow)
    await countAttemptInWindow(scope, 'another subject', window)

    expect(await attemptsIn(window)).toBe(1)
    expect(await attemptsIn(laterWindow)).toBe(1)
    expect(await attemptsIn(window, 'another subject')).toBe(1)
  })
})

describe('forgiving an attempt', () => {
  it('takes it off the window it was counted against and leaves the others alone', async () => {
    await countAttemptInWindow(scope, subject, window)
    await countAttemptInWindow(scope, subject, window)
    await countAttemptInWindow(scope, subject, laterWindow)

    await forgiveAttemptInWindow(scope, subject, window)

    expect(await attemptsIn(window)).toBe(1)
    expect(await attemptsIn(laterWindow)).toBe(1)
  })

  it('leaves a window nobody has been counted against at nothing, rather than below it', async () => {
    await forgiveAttemptInWindow(scope, subject, window)
    await countAttemptInWindow(scope, subject, window)
    await forgiveAttemptInWindow(scope, subject, window)
    await forgiveAttemptInWindow(scope, subject, window)

    // Never negative: a count below zero would be an allowance nobody earned, handed to whoever
    // is counted in that window next.
    expect(await attemptsIn(window)).toBe(0)
  })
})
