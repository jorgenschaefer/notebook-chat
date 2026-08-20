import { handleCallback } from '@vercel/queue'
import { describe, expect, it, vi } from 'vitest'
import { recordSmokeArrival } from './recordSmokeArrival'
import { POST } from './route'

vi.mock('@vercel/queue', () => ({ handleCallback: vi.fn(() => async () => new Response()) }))

describe('the smoke queue consumer', () => {
  it('answers a delivery by recording its arrival', () => {
    expect(handleCallback).toHaveBeenCalledWith(recordSmokeArrival)
  })

  it('exposes that handler as POST, which is the method the queue delivers with', () => {
    expect(vi.mocked(handleCallback).mock.results[0].value).toBe(POST)
  })
})
