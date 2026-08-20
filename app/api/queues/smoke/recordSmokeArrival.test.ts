import { afterEach, describe, expect, it, vi } from 'vitest'
import { recordSmokeArrival } from './recordSmokeArrival'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('recording a smoke message arrival', () => {
  it('writes one line carrying the publish time, so the round trip is visible in the runtime log', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    recordSmokeArrival(
      { publishedAt: '2026-08-20T10:00:00.000Z' },
      { messageId: 'msg-7', deliveryCount: 1 },
    )

    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls[0][0]).toBe(
      'smoke message arrived: messageId=msg-7 publishedAt=2026-08-20T10:00:00.000Z deliveryCount=1',
    )
  })
})
