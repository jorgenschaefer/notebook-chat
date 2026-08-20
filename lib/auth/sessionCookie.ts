import type { NextResponse } from 'next/server'
import { SESSION_LIFETIME_MS } from './session'

export const SESSION_COOKIE_NAME = 'session'

/**
 * `HttpOnly` keeps the token away from any script on the page, `Secure` keeps it off plaintext
 * connections, and `SameSite=Lax` is half of the CSRF defence - the other half is the `Origin`
 * check every mutating request passes through first.
 */
const sessionCookieAttributes = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const

export function setSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    // The browser forgets the cookie exactly when the session behind it expires, so a signed-out
    // browser is not left presenting a token the server will only ever refuse.
    maxAge: SESSION_LIFETIME_MS / 1000,
    ...sessionCookieAttributes,
  })
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: '',
    maxAge: 0,
    ...sessionCookieAttributes,
  })
}
