import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signInFromBrowser } from './signInFromBrowser'

const credentials = { email: 'reviewer@example.invalid', password: 'the password' }

const fetchStub = vi.fn()

beforeEach(() => {
  fetchStub.mockReset()
  vi.stubGlobal('fetch', fetchStub)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('signing in from the browser', () => {
  it('submits the credentials to the sign-in route', async () => {
    fetchStub.mockResolvedValue(new Response(null, { status: 204 }))

    await signInFromBrowser(credentials)

    expect(fetchStub).toHaveBeenCalledWith('/api/auth/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(credentials),
    })
  })

  it('reports a session opened when the route accepted them', async () => {
    fetchStub.mockResolvedValue(new Response(null, { status: 204 }))

    await expect(signInFromBrowser(credentials)).resolves.toEqual({ signedIn: true })
  })

  it('carries back the reason the route gave for refusing them', async () => {
    fetchStub.mockResolvedValue(
      Response.json({ message: 'That email and password do not match an account.' }, { status: 401 }),
    )

    await expect(signInFromBrowser(credentials)).resolves.toEqual({
      signedIn: false,
      message: 'That email and password do not match an account.',
    })
  })

  it('says something a reader can act on when the request never reached the route', async () => {
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(signInFromBrowser(credentials)).resolves.toEqual({
      signedIn: false,
      message: 'Sign-in failed. Try again in a moment.',
    })
  })

  it('says something a reader can act on when the route answers with no reason at all', async () => {
    fetchStub.mockResolvedValue(new Response('<html>a gateway error</html>', { status: 502 }))

    await expect(signInFromBrowser(credentials)).resolves.toEqual({
      signedIn: false,
      message: 'Sign-in failed. Try again in a moment.',
    })
  })
})
