// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AppShell } from './appShell'

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }))

const aNotebook = { id: 'aqueducts', title: 'Roman aqueducts' }

describe('the application shell', () => {
  it('carries the product name, so every page says what it is part of', () => {
    expect(renderToStaticMarkup(<AppShell>a page</AppShell>)).toContain('NotebookLM MVP')
  })

  it('makes the product name the way back to the list, which is the only way back there is', () => {
    document.body.innerHTML = renderToStaticMarkup(
      <AppShell notebook={aNotebook}>a page</AppShell>,
    )

    expect(screen.getByRole('link', { name: 'NotebookLM MVP' }).getAttribute('href')).toBe(
      '/notebooks',
    )
  })

  it('names the notebook being read, so the top bar says where the reader is', () => {
    const markup = renderToStaticMarkup(<AppShell notebook={aNotebook}>a page</AppShell>)

    expect(markup).toContain('Roman aqueducts')
  })

  it('offers deleting the notebook being read, beside the name of it', () => {
    document.body.innerHTML = renderToStaticMarkup(
      <AppShell notebook={aNotebook}>a page</AppShell>,
    )

    expect(
      screen.getByRole('button', { name: 'Notebook actions for “Roman aqueducts”' }),
    ).toBeDefined()
  })

  it('offers deleting nothing on a page that is about no notebook', () => {
    document.body.innerHTML = renderToStaticMarkup(<AppShell>a page</AppShell>)

    expect(screen.queryByRole('button', { name: /Notebook actions/ })).toBeNull()
  })

  it('names no notebook on a page that is about none, rather than an empty heading', () => {
    expect(renderToStaticMarkup(<AppShell>a page</AppShell>)).not.toContain('<h1')
  })

  it('offers the account a way out of itself', () => {
    expect(renderToStaticMarkup(<AppShell>a page</AppShell>)).toContain('Sign out')
  })

  it('renders the page it was wrapped around', () => {
    expect(renderToStaticMarkup(<AppShell>a page</AppShell>)).toContain('a page')
  })
})
