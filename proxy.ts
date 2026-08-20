import { NextResponse, type NextRequest } from 'next/server'

const methodsThatChangeNothing = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * The cross-site check every mutating request passes before any handler sees it. Together with
 * the session cookie's `SameSite=Lax`, it is what stands between a signed-in browser and a form
 * on another site posting on its behalf: `SameSite` keeps the cookie off the request, and this
 * refuses the request outright if a browser ever sends one anyway.
 *
 * Methods that change nothing are exempt, and so is a request naming no origin at all - a
 * server-to-server caller such as the queue infrastructure sends none, and it carries no cookie
 * this could be defending.
 */
export default function proxy(request: NextRequest): NextResponse {
  const origin = request.headers.get('origin')

  if (
    !methodsThatChangeNothing.has(request.method) &&
    origin &&
    origin !== applicationOrigin(request)
  ) {
    return NextResponse.json({ message: 'This request did not come from this site.' }, { status: 403 })
  }

  return NextResponse.next()
}

// The forwarded host, because the platform terminates TLS and proxies to an internal hostname:
// the request's own URL names that internal host, which is not what the browser was told.
function applicationOrigin(request: NextRequest): string {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const protocol = request.headers.get('x-forwarded-proto') ?? 'https'

  return `${protocol}://${host}`
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
