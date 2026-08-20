import { NextResponse, type NextRequest } from 'next/server'
import { setSessionCookie } from '@/lib/auth/sessionCookie'
import { signIn, type Credentials } from '@/lib/auth/signIn'
import { getClientAddress } from '@/lib/http/clientAddress'

/** Long enough for any address the standard allows, short enough not to be a lever. */
const maximumEmailLength = 320
const maximumPasswordLength = 1024

export async function POST(request: NextRequest): Promise<Response> {
  const credentials = await readCredentials(request)

  if (!credentials) {
    return NextResponse.json({ message: 'Sign in with an email and a password.' }, { status: 400 })
  }

  const outcome = await signIn(credentials, getClientAddress(request.headers))

  if (outcome.outcome === 'rateLimited') {
    return NextResponse.json(
      {
        message: `Too many failed sign-in attempts. Try again after ${inWords(outcome.resetsAt)}.`,
        resetsAt: outcome.resetsAt.toISOString(),
      },
      { status: 429, headers: { 'retry-after': String(outcome.retryAfterSeconds) } },
    )
  }

  // One message for an unknown email and for a wrong password alike: which of the two it was is
  // exactly what a visitor guessing at addresses is trying to find out.
  if (outcome.outcome === 'refused') {
    return NextResponse.json(
      { message: 'That email and password do not match an account.' },
      { status: 401 },
    )
  }

  const response = new NextResponse(null, { status: 204 })
  setSessionCookie(response, outcome.token)

  return response
}

async function readCredentials(request: NextRequest): Promise<Credentials | null> {
  const submitted: unknown = await request.json().catch(() => null)

  if (!submitted || typeof submitted !== 'object') {
    return null
  }

  const { email, password } = submitted as Record<string, unknown>

  if (typeof email !== 'string') {
    return null
  }

  // Trimmed once, here at the edge, so that everything inward works on one form of the address:
  // a pasted email easily carries a leading space or a trailing newline. The password is left
  // exactly as typed, because a blank at either end of it may be a character the user chose.
  const address = email.trim()

  if (!address || address.length > maximumEmailLength) {
    return null
  }

  if (typeof password !== 'string' || !password || password.length > maximumPasswordLength) {
    return null
  }

  return { email: address, password }
}

function inWords(resetsAt: Date): string {
  const time = resetsAt.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  })
  const date = resetsAt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

  return `${time} UTC on ${date}`
}
