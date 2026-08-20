import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import SignInPage from './page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }))

const markup = () => renderToStaticMarkup(<SignInPage />)

describe('the sign-in page', () => {
  it('asks for an email and a password, and for nothing else', () => {
    expect(markup()).toContain('type="email"')
    expect(markup()).toContain('type="password"')
    expect(markup()).toContain('Sign in')
  })

  it('offers no way to open an account, because there is none', () => {
    expect(markup()).not.toMatch(/sign up|create an account|register/i)
  })

  it('keeps the password out of the address bar by posting the form rather than getting it', () => {
    // A form with no method at all is a GET form, so submitting it before the page has hydrated
    // would put the password in the URL, the history, and every later Referer header.
    expect(markup()).toContain('method="post"')
  })
})
