import { cookies } from 'next/headers'
import type { NextRequest } from 'next/server'
import { getUserIdForSessionToken } from './session'
import { SESSION_COOKIE_NAME } from './sessionCookie'

/**
 * Who is signed in, for a page or any other server component. Everything that renders a user's
 * own data asks here rather than reading the cookie itself, so there is one place the session
 * can be misread and one place to change if it ever moves.
 */
export async function getCurrentUserId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value

  return token ? getUserIdForSessionToken(token) : null
}

/**
 * Who is signed in, for a route handler, which is handed the request and so needs no framework
 * request scope to read it. Same rule as above: a handler asks here rather than working out for
 * itself who the cookie names. Signing out is the one handler that reads the cookie directly,
 * because what it needs is the token to revoke and not the user behind it.
 */
export async function getCurrentUserIdForRequest(request: NextRequest): Promise<string | null> {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value

  return token ? getUserIdForSessionToken(token) : null
}
