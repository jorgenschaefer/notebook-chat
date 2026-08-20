import { afterEach, describe, expect, it, vi } from 'vitest'

const clientHolder = globalThis as { prismaClient?: unknown }

afterEach(() => {
  vi.unstubAllEnvs()
  delete clientHolder.prismaClient
})

describe('the application database client', () => {
  it('refuses to start without DATABASE_URL rather than falling back to another connection', async () => {
    vi.stubEnv('DATABASE_URL', undefined)
    vi.stubEnv('DIRECT_DATABASE_URL', 'postgresql://someone@somewhere/unpooled')
    vi.resetModules()
    delete clientHolder.prismaClient

    await expect(import('./prismaClient')).rejects.toThrow(/DATABASE_URL/)
  })
})
