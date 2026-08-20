import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { signIn } from '@/lib/auth/signIn'
import { POST } from './route'

vi.mock('@/lib/auth/signIn', () => ({ signIn: vi.fn() }))

const signInStub = vi.mocked(signIn)

const credentials = { email: 'reviewer@example.invalid', password: 'the password' }

function signInRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest('https://notebooklm.example/api/auth/sign-in', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

beforeEach(() => {
  signInStub.mockReset()
  signInStub.mockResolvedValue({ outcome: 'refused' })
})

describe('a sign-in that succeeds', () => {
  beforeEach(() => {
    signInStub.mockResolvedValue({ outcome: 'signedIn', token: 'aSessionToken' })
  })

  it('answers with the session cookie and nothing else', async () => {
    const response = await POST(signInRequest(credentials))

    expect(response.status).toBe(204)
    expect(response.headers.get('set-cookie')).toContain('session=aSessionToken')
    expect(response.headers.get('set-cookie')).toContain('HttpOnly')
  })

  it('is attempted with the credentials submitted and the address the platform reports', async () => {
    await POST(signInRequest(credentials, { 'x-forwarded-for': '203.0.113.7, 198.51.100.4' }))

    expect(signInStub).toHaveBeenCalledWith(credentials, '203.0.113.7')
  })

  it('is attempted with an email free of the blanks a paste leaves around it', async () => {
    await POST(signInRequest({ ...credentials, email: `  ${credentials.email}\n` }))

    expect(signInStub).toHaveBeenCalledWith(credentials, expect.anything())
  })
})

describe('a sign-in that is refused', () => {
  it('says only that the credentials were wrong, and sets no cookie', async () => {
    const response = await POST(signInRequest(credentials))

    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toEqual({
      message: 'That email and password do not match an account.',
    })
    expect(response.headers.get('set-cookie')).toBeNull()
  })
})

describe('a sign-in refused for too many failed attempts', () => {
  const resetsAt = new Date('2026-03-01T12:15:00.000Z')

  beforeEach(() => {
    signInStub.mockResolvedValue({ outcome: 'rateLimited', resetsAt, retryAfterSeconds: 900 })
  })

  it('says when the caller may try again, in a header and in words', async () => {
    const response = await POST(signInRequest(credentials))

    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('900')
    await expect(response.json()).resolves.toEqual({
      message: 'Too many failed sign-in attempts. Try again after 12:15 UTC on 1 March 2026.',
      resetsAt: resetsAt.toISOString(),
    })
  })

  it('sets no cookie', async () => {
    expect((await POST(signInRequest(credentials))).headers.get('set-cookie')).toBeNull()
  })
})

describe('a sign-in submitted as something other than an email and a password', () => {
  it.each([
    ['a body that is not JSON', 'not json at all'],
    ['a missing password', { email: credentials.email }],
    ['a password that is not a string', { email: credentials.email, password: 12345 }],
    ['an empty email', { email: '   ', password: credentials.password }],
    ['an email longer than any address', { email: `${'a'.repeat(321)}@x.invalid`, password: 'p' }],
    ['a password longer than any passphrase', { email: credentials.email, password: 'p'.repeat(1025) }],
  ])('is refused as malformed: %s', async (_case, body) => {
    const response = await POST(signInRequest(body))

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({
      message: 'Sign in with an email and a password.',
    })
    expect(signInStub).not.toHaveBeenCalled()
  })
})
