import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import LandingPage from './page'

describe('the landing page', () => {
  it('names the product, so the public URL answers with something recognisable', () => {
    expect(renderToStaticMarkup(<LandingPage />)).toContain('NotebookLM MVP')
  })

  it('shows the way to the sign-in page, which is the only way in', () => {
    expect(renderToStaticMarkup(<LandingPage />)).toContain('href="/sign-in"')
  })
})
