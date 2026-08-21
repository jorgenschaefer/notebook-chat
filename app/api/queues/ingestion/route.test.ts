import { handleCallback } from '@vercel/queue'
import { describe, expect, it, vi } from 'vitest'
import { ingestSource } from '@/lib/ingestion/ingestSource'
import { POST } from './route'

vi.mock('@vercel/queue', () => ({ handleCallback: vi.fn(() => async () => new Response()) }))

describe('the ingestion queue consumer', () => {
  it('answers a delivery by ingesting the source it names', () => {
    expect(handleCallback).toHaveBeenCalledWith(ingestSource)
  })

  it('exposes that handler as POST, which is the method the queue delivers with', () => {
    expect(vi.mocked(handleCallback).mock.results[0].value).toBe(POST)
  })
})
