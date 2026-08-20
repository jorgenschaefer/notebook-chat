import { send } from '@vercel/queue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SMOKE_TOPIC, sendSmokeMessage } from './smokeQueue'

vi.mock('@vercel/queue', () => ({ send: vi.fn() }))

const sendStub = vi.mocked(send)

describe('publishing to the smoke topic', () => {
  beforeEach(() => {
    sendStub.mockReset()
    sendStub.mockResolvedValue({ messageId: 'msg-1' })
  })

  it('publishes on the topic the consumer is subscribed to, and answers with the queue id', async () => {
    const message = { publishedAt: '2026-08-20T10:00:00.000Z' }

    await expect(sendSmokeMessage(message)).resolves.toEqual({ messageId: 'msg-1' })
    expect(sendStub).toHaveBeenCalledWith(SMOKE_TOPIC, message)
  })
})
