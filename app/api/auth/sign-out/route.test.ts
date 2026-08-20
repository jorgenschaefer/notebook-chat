import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { revokeSession } from '@/lib/auth/session'
import { POST } from './route'

vi.mock('@/lib/auth/session', () => ({ revokeSession: vi.fn() }))

const revokeSessionStub = vi.mocked(revokeSession)

function signOutRequest(cookieHeader?: string): NextRequest {
  return new NextRequest('https://notebooklm.example/api/auth/sign-out', {
    method: 'POST',
    headers: cookieHeader ? { cookie: cookieHeader } : {},
  })
}

beforeEach(() => {
  revokeSessionStub.mockReset()
})

describe('signing out', () => {
  it('revokes the session the browser presented', async () => {
    await POST(signOutRequest('session=aSessionToken'))

    expect(revokeSessionStub).toHaveBeenCalledWith('aSessionToken')
  })

  it('empties the cookie, so the browser stops presenting a token that is now refused', async () => {
    const response = await POST(signOutRequest('session=aSessionToken'))

    expect(response.status).toBe(204)
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0')
    expect(response.headers.get('set-cookie')).not.toContain('aSessionToken')
  })

  it('leaves a browser that presented no session in the state it asked for', async () => {
    const response = await POST(signOutRequest())

    expect(response.status).toBe(204)
    expect(revokeSessionStub).not.toHaveBeenCalled()
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0')
  })
})
