import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signOutFromBrowser } from './signOutFromBrowser'

const fetchStub = vi.fn()

beforeEach(() => {
  fetchStub.mockReset()
  fetchStub.mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchStub)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('signing out from the browser', () => {
  it('asks the sign-out route to revoke the session the cookie carries', async () => {
    await signOutFromBrowser()

    expect(fetchStub).toHaveBeenCalledWith('/api/auth/sign-out', { method: 'POST' })
  })

  it('gives up rather than throwing when the request never reaches the route', async () => {
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'))

    // The caller sends the browser to the sign-in page next, which is where someone who cannot
    // reach the application should end up anyway; throwing here would leave them on the list.
    await expect(signOutFromBrowser()).resolves.toBeUndefined()
  })
})
