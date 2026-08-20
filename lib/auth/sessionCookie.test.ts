import { NextResponse } from 'next/server'
import { describe, expect, it } from 'vitest'
import { clearSessionCookie, setSessionCookie } from '@/lib/auth/sessionCookie'

function setCookieHeader(apply: (response: NextResponse) => void): string {
  const response = new NextResponse(null, { status: 204 })

  apply(response)

  return response.headers.get('set-cookie') ?? ''
}

describe('the session cookie', () => {
  it('carries the token out of reach of scripts, off plaintext, and off cross-site requests', () => {
    const header = setCookieHeader((response) => setSessionCookie(response, 'aSessionToken'))

    expect(header).toContain('session=aSessionToken')
    expect(header).toContain('HttpOnly')
    expect(header).toContain('Secure')
    expect(header).toContain('SameSite=lax')
    expect(header).toContain('Path=/')
  })

  it('lasts as long as the session behind it and no longer', () => {
    const header = setCookieHeader((response) => setSessionCookie(response, 'aSessionToken'))

    expect(header).toContain(`Max-Age=${7 * 24 * 60 * 60}`)
  })

  it('is cleared by an expiry the browser has already passed, so signing out empties it at once', () => {
    const header = setCookieHeader(clearSessionCookie)

    expect(header).toContain('session=')
    expect(header).not.toContain('session=aSessionToken')
    expect(header).toContain('Max-Age=0')
    expect(header).toContain('HttpOnly')
  })
})
