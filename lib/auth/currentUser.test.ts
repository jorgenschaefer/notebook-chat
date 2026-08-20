import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserId, getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { getUserIdForSessionToken } from '@/lib/auth/session'

vi.mock('next/headers', () => ({ cookies: vi.fn() }))
vi.mock('@/lib/auth/session', () => ({ getUserIdForSessionToken: vi.fn() }))

const cookiesStub = vi.mocked(cookies)
const getUserIdForSessionTokenStub = vi.mocked(getUserIdForSessionToken)

function requestCarrying(cookieHeader: string | undefined): NextRequest {
  return new NextRequest('https://notebooklm.example/api/notebooks', {
    headers: cookieHeader ? { cookie: cookieHeader } : {},
  })
}

beforeEach(() => {
  getUserIdForSessionTokenStub.mockReset()
  getUserIdForSessionTokenStub.mockResolvedValue('user-1')
  cookiesStub.mockReset()
})

describe('the user a request is signed in as', () => {
  it('is the one the session token in its cookie belongs to', async () => {
    await expect(getCurrentUserIdForRequest(requestCarrying('session=a-token'))).resolves.toBe(
      'user-1',
    )
    expect(getUserIdForSessionTokenStub).toHaveBeenCalledWith('a-token')
  })

  it('is nobody when the request carries no cookie at all', async () => {
    await expect(getCurrentUserIdForRequest(requestCarrying(undefined))).resolves.toBeNull()
    expect(getUserIdForSessionTokenStub).not.toHaveBeenCalled()
  })

  it('is nobody when the cookies it carries include no session', async () => {
    await expect(getCurrentUserIdForRequest(requestCarrying('theme=dark'))).resolves.toBeNull()
    expect(getUserIdForSessionTokenStub).not.toHaveBeenCalled()
  })

  it('is found among the other cookies a browser sends', async () => {
    await expect(
      getCurrentUserIdForRequest(requestCarrying('theme=dark; session=a-token; seen=1')),
    ).resolves.toBe('user-1')
    expect(getUserIdForSessionTokenStub).toHaveBeenCalledWith('a-token')
  })

  it('is nobody when the token belongs to no unexpired session', async () => {
    getUserIdForSessionTokenStub.mockResolvedValue(null)

    await expect(getCurrentUserIdForRequest(requestCarrying('session=a-token'))).resolves.toBeNull()
  })
})

describe('the user a rendering page is signed in as', () => {
  it('is the one the session cookie of the request being rendered belongs to', async () => {
    cookiesStub.mockResolvedValue({
      get: () => ({ name: 'session', value: 'a-token' }),
    } as unknown as Awaited<ReturnType<typeof cookies>>)

    await expect(getCurrentUserId()).resolves.toBe('user-1')
    expect(getUserIdForSessionTokenStub).toHaveBeenCalledWith('a-token')
  })

  it('is nobody when that request carries no session cookie', async () => {
    cookiesStub.mockResolvedValue({
      get: () => undefined,
    } as unknown as Awaited<ReturnType<typeof cookies>>)

    await expect(getCurrentUserId()).resolves.toBeNull()
    expect(getUserIdForSessionTokenStub).not.toHaveBeenCalled()
  })
})
