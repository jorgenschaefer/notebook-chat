import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  countAttemptAgainstRateLimit,
  forgiveCountedAttempt,
  type RateLimit,
} from '@/lib/rateLimit/rateLimit'
import { countAttemptInWindow, forgiveAttemptInWindow } from '@/lib/rateLimit/rateLimitStore'

vi.mock('@/lib/rateLimit/rateLimitStore', () => ({
  countAttemptInWindow: vi.fn(),
  forgiveAttemptInWindow: vi.fn(),
}))

const countAttemptInWindowStub = vi.mocked(countAttemptInWindow)
const forgiveAttemptInWindowStub = vi.mocked(forgiveAttemptInWindow)

const threeADay: RateLimit = { scope: 'a scope', attempts: 3, windowMs: 24 * 60 * 60 * 1000 }

// A time that is not on a window boundary, so a window this test asserts on is one the code
// derived rather than one that happens to equal the clock.
const noon = new Date('2026-03-01T12:00:00.000Z')
const midnightBefore = new Date('2026-03-01T00:00:00.000Z')
const midnightAfter = new Date('2026-03-02T00:00:00.000Z')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(noon)
  countAttemptInWindowStub.mockReset()
  countAttemptInWindowStub.mockResolvedValue(1)
  forgiveAttemptInWindowStub.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('an attempt counted against a rate limit', () => {
  it('is counted in the window it falls in, before the caller learns whether it may proceed', async () => {
    await countAttemptAgainstRateLimit(threeADay, 'a subject')

    expect(countAttemptInWindowStub).toHaveBeenCalledWith('a scope', 'a subject', midnightBefore)
  })

  it('is within the limit while the window holds no more attempts than the limit allows', async () => {
    countAttemptInWindowStub.mockResolvedValue(3)

    await expect(countAttemptAgainstRateLimit(threeADay, 'a subject')).resolves.toMatchObject({
      withinLimit: true,
    })
  })

  it('is over it on the attempt after the last one the limit allows, and says when that ends', async () => {
    countAttemptInWindowStub.mockResolvedValue(4)

    await expect(countAttemptAgainstRateLimit(threeADay, 'a subject')).resolves.toEqual({
      withinLimit: false,
      resetsAt: midnightAfter,
      retryAfterSeconds: 12 * 60 * 60,
      countedAgainst: { scope: 'a scope', subject: 'a subject', windowStart: midnightBefore },
    })
  })

  it('counts against the window its own attempt falls in, not the one before it', async () => {
    vi.setSystemTime(midnightAfter)

    await countAttemptAgainstRateLimit(threeADay, 'a subject')

    expect(countAttemptInWindowStub).toHaveBeenCalledWith('a scope', 'a subject', midnightAfter)
  })
})

describe('an attempt forgiven again', () => {
  it('is taken off the very window it was counted against, however long ago that was', async () => {
    const attempt = await countAttemptAgainstRateLimit(threeADay, 'a subject')

    // The clock has moved into the next window while the caller was deciding, which is the case
    // that a window recomputed here rather than remembered would take it off the wrong counter.
    vi.setSystemTime(midnightAfter)
    await forgiveCountedAttempt(attempt)

    expect(forgiveAttemptInWindowStub).toHaveBeenCalledWith('a scope', 'a subject', midnightBefore)
  })
})
