// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Source, SourceStatus } from '@/lib/notebooks/notebookStore'
import { SourceList } from './sourceList'

function source(title: string, status: SourceStatus): Source {
  return {
    id: title.toLowerCase().replaceAll(' ', '-'),
    title,
    kind: 'TEXT',
    status,
    errorMessage: null,
    createdAt: new Date('2026-08-20T12:00:00.000Z'),
  }
}

function renderSources(sources: Source[]): string {
  const markup = renderToStaticMarkup(<SourceList sources={sources} />)
  document.body.innerHTML = markup

  return markup
}

describe('the sources a notebook holds', () => {
  it('are listed by the titles their owner gave them', () => {
    renderSources([source('Aqueduct maintenance', 'READY'), source('Arch construction', 'READY')])

    expect(screen.getByText('Aqueduct maintenance')).toBeDefined()
    expect(screen.getByText('Arch construction')).toBeDefined()
  })

  it.each([
    ['PENDING' as const, 'Waiting'],
    ['INDEXING' as const, 'Indexing'],
    ['READY' as const, 'Ready'],
    ['FAILED' as const, 'Failed'],
  ])('say where they have got to: %s reads as %s', (status, shown) => {
    renderSources([source('Aqueduct maintenance', status)])

    const listed = screen.getByRole('listitem')

    expect(within(listed).getByText(shown)).toBeDefined()
  })

  it('say it beside the source it is about, not somewhere else on the page', () => {
    renderSources([source('Aqueduct maintenance', 'READY'), source('Arch construction', 'PENDING')])

    const [first, second] = screen.getAllByRole('listitem')

    expect(within(first).getByText('Ready')).toBeDefined()
    expect(within(second).getByText('Waiting')).toBeDefined()
  })
})

describe('a notebook with no sources yet', () => {
  it('says what a source is for rather than showing an empty list', () => {
    renderSources([])

    // Offering only what the dialog beside it can actually take: the upload tab does not exist
    // yet, so an invitation to add a PDF is one the product cannot honour.
    expect(screen.getByText(/^Paste in some text[^.]*\.$/)).toBeDefined()
    expect(screen.queryByRole('list')).toBeNull()
  })
})
