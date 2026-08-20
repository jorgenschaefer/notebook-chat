import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sendSmokeMessage } from '@/lib/smoke/smokeQueue'
import { POST } from './route'

vi.mock('@/lib/smoke/smokeQueue', () => ({ sendSmokeMessage: vi.fn() }))

const sendSmokeMessageStub = vi.mocked(sendSmokeMessage)

describe('publishing a smoke message', () => {
  beforeEach(() => {
    sendSmokeMessageStub.mockReset()
    sendSmokeMessageStub.mockResolvedValue({ messageId: 'msg-7' })
  })

  it('accepts the request and answers with the id the queue assigned', async () => {
    const response = await POST()

    expect(response.status).toBe(202)
    await expect(response.json()).resolves.toEqual({
      messageId: 'msg-7',
      publishedAt: expect.any(String),
    })
  })

  it('stamps the message and the response with one publish time, so an arrival can be tied back to this request', async () => {
    const before = Date.now()

    const response = await POST()

    const { publishedAt } = await response.json()
    expect(sendSmokeMessageStub).toHaveBeenCalledWith({ publishedAt })
    expect(Date.parse(publishedAt)).toBeGreaterThanOrEqual(before)
    expect(Date.parse(publishedAt)).toBeLessThanOrEqual(Date.now())
  })
})
