// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SignInForm } from './signInForm'
import { signInFromBrowser } from './signInFromBrowser'

vi.mock('next/navigation', () => ({ useRouter: vi.fn() }))
vi.mock('./signInFromBrowser', () => ({ signInFromBrowser: vi.fn() }))

const signInFromBrowserStub = vi.mocked(signInFromBrowser)
const replace = vi.fn()
const refresh = vi.fn()

function submitCredentials(): void {
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'reviewer@example.invalid' },
  })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'the password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

beforeEach(() => {
  replace.mockReset()
  refresh.mockReset()
  vi.mocked(useRouter).mockReturnValue({ replace, refresh } as unknown as ReturnType<
    typeof useRouter
  >)
  signInFromBrowserStub.mockReset()
  signInFromBrowserStub.mockResolvedValue({ signedIn: true })
})

afterEach(cleanup)

describe('the sign-in form', () => {
  it('submits what was typed into it', async () => {
    render(<SignInForm />)

    submitCredentials()

    await waitFor(() =>
      expect(signInFromBrowserStub).toHaveBeenCalledWith({
        email: 'reviewer@example.invalid',
        password: 'the password',
      }),
    )
  })

  it('lands the signed-in user on their notebook list', async () => {
    render(<SignInForm />)

    submitCredentials()

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/notebooks'))
    // The list is rendered on the server for whoever the cookie now names, so the cached render
    // made for a signed-out visitor has to go with it.
    expect(refresh).toHaveBeenCalled()
  })

  it('shows a refusal where the reader is looking, and stays put', async () => {
    signInFromBrowserStub.mockResolvedValue({
      signedIn: false,
      message: 'That email and password do not match an account.',
    })
    render(<SignInForm />)

    submitCredentials()

    const refusal = await screen.findByRole('alert')
    expect(refusal.textContent).toBe('That email and password do not match an account.')
    expect(replace).not.toHaveBeenCalled()
  })

  it('lets the reader try again after a refusal', async () => {
    signInFromBrowserStub.mockResolvedValue({ signedIn: false, message: 'No.' })
    render(<SignInForm />)

    submitCredentials()
    await screen.findByRole('alert')

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Sign in' }).disabled).toBe(false)
  })
})
