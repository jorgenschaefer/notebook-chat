import { describe, expect, it } from 'vitest'
import { createSessionToken, hashSessionToken } from '@/lib/auth/sessionToken'

describe('a session token', () => {
  it('carries 256 bits of entropy', () => {
    const { token } = createSessionToken()

    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
  })

  it('is a fresh token every time it is created', () => {
    expect(createSessionToken().token).not.toEqual(createSessionToken().token)
  })

  it('is created beside the hash the database stores, which is not the token itself', () => {
    const { token, tokenHash } = createSessionToken()

    expect(tokenHash).not.toEqual(token)
    expect(tokenHash).toEqual(hashSessionToken(token))
  })

  it('hashes to the same value whenever the same token comes back', () => {
    const { token } = createSessionToken()

    expect(hashSessionToken(token)).toEqual(hashSessionToken(token))
  })

  it('cannot be recovered from its hash, which is a SHA-256 digest', () => {
    const { token, tokenHash } = createSessionToken()

    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/)
    expect(tokenHash).not.toContain(token)
  })
})
