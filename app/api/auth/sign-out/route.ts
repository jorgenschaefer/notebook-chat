import { NextResponse, type NextRequest } from 'next/server'
import { revokeSession } from '@/lib/auth/session'
import { SESSION_COOKIE_NAME, clearSessionCookie } from '@/lib/auth/sessionCookie'

export async function POST(request: NextRequest): Promise<Response> {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value

  if (token) {
    await revokeSession(token)
  }

  // The cookie is cleared whether or not there was a session behind it: a browser holding a token
  // the server no longer knows should stop holding it either way.
  const response = new NextResponse(null, { status: 204 })
  clearSessionCookie(response)

  return response
}
