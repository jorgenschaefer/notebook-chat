// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SignOutButton } from './signOutButton'
import { signOutFromBrowser } from './signOutFromBrowser'

vi.mock('next/navigation', () => ({ useRouter: vi.fn() }))
vi.mock('./signOutFromBrowser', () => ({ signOutFromBrowser: vi.fn() }))

const signOutFromBrowserStub = vi.mocked(signOutFromBrowser)
const replace = vi.fn()
const refresh = vi.fn()

beforeEach(() => {
  replace.mockReset()
  refresh.mockReset()
  vi.mocked(useRouter).mockReturnValue({ replace, refresh } as unknown as ReturnType<
    typeof useRouter
  >)
  signOutFromBrowserStub.mockReset()
  signOutFromBrowserStub.mockResolvedValue(undefined)
})

afterEach(cleanup)

describe('the sign-out button', () => {
  it('revokes the session before it goes anywhere', async () => {
    render(<SignOutButton />)

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    await waitFor(() => expect(signOutFromBrowserStub).toHaveBeenCalled())
    expect(replace).toHaveBeenCalledWith('/sign-in')
    // Without this the notebook list rendered for the signed-in user stays in the client cache,
    // still showing their notebooks to whoever is at the machine next.
    expect(refresh).toHaveBeenCalled()
  })
})
