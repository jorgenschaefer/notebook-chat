import { send } from '@vercel/queue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { INGESTION_TOPIC, publishSourceForIngestion } from './ingestionQueue'

vi.mock('@vercel/queue', () => ({ send: vi.fn() }))

const sendStub = vi.mocked(send)

const message = { ownerId: 'the-owner', sourceId: 'the-source' }

beforeEach(() => {
  sendStub.mockReset()
})

describe('a source handed to the queue to be ingested', () => {
  it('goes to the topic the consumer is subscribed to, or it reaches nobody at all', async () => {
    await publishSourceForIngestion(message)

    expect(sendStub).toHaveBeenCalledWith(INGESTION_TOPIC, message, expect.anything())
  })

  it('carries which source to ingest and who it belongs to, since the consumer reads neither', async () => {
    await publishSourceForIngestion(message)

    expect(sendStub.mock.calls[0]?.[1]).toEqual(message)
  })

  it('is keyed by the source, so publishing twice for one source delivers one message', async () => {
    await publishSourceForIngestion(message)

    expect(sendStub.mock.calls[0]?.[2]).toMatchObject({ idempotencyKey: 'the-source' })
  })
})
