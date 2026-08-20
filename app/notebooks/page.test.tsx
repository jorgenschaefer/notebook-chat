import { redirect } from 'next/navigation'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserId } from '@/lib/auth/currentUser'
import NotebooksPage from './page'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserId: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('redirected')
  }),
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}))

const getCurrentUserIdStub = vi.mocked(getCurrentUserId)
const redirectStub = vi.mocked(redirect)

beforeEach(() => {
  getCurrentUserIdStub.mockReset()
  redirectStub.mockClear()
})

describe('the notebook list', () => {
  it('sends a visitor who is not signed in to the sign-in page', async () => {
    getCurrentUserIdStub.mockResolvedValue(null)

    await expect(NotebooksPage()).rejects.toThrow('redirected')
    expect(redirectStub).toHaveBeenCalledWith('/sign-in')
  })

  it('greets a signed-in user with a notebook list that is still empty', async () => {
    getCurrentUserIdStub.mockResolvedValue('user-1')

    const markup = renderToStaticMarkup(await NotebooksPage())

    expect(markup).toContain('Your notebooks')
    expect(redirectStub).not.toHaveBeenCalled()
  })

  it('offers the signed-in user a way back out', async () => {
    getCurrentUserIdStub.mockResolvedValue('user-1')

    expect(renderToStaticMarkup(await NotebooksPage())).toContain('Sign out')
  })
})
