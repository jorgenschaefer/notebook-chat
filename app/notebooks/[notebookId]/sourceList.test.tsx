// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import type { ListedSource, SourceStatus } from '@/lib/notebooks/notebookStore'
import { SourceList } from './sourceList'

function source(title: string, status: SourceStatus): ListedSource {
  return {
    id: title.toLowerCase().replaceAll(' ', '-'),
    title,
    kind: 'TEXT',
    status,
    errorMessage: null,
  }
}

function renderSources(sources: ListedSource[]): string {
  const markup = renderToStaticMarkup(<SourceList sources={sources} />)
  document.body.innerHTML = markup

  return markup
}

afterEach(() => {
  // What `renderSources` wrote is not React's to unmount, and a test that renders into the body
  // would otherwise find the last test's markup sitting beside its own.
  document.body.innerHTML = ''
})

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

describe('the affordance a source carries beside its name', () => {
  const spinnerIn = (listed: HTMLElement) => listed.querySelector('.animate-spin')
  const checkIn = (listed: HTMLElement) => within(listed).queryByText('\u2713')

  it.each([['PENDING' as const], ['INDEXING' as const]])(
    'turns while the source is on its way in: %s',
    (status) => {
      renderSources([source('Aqueduct maintenance', status)])

      const listed = screen.getByRole('listitem')

      expect(spinnerIn(listed)).not.toBeNull()
      expect(checkIn(listed)).toBeNull()
    },
  )

  it('turns for a source the queue is retrying, which is in progress rather than failed', () => {
    // A delivery that failed with attempts left leaves the source indexing, and a reader who was
    // shown a failure would delete and re-add work that is already being redone.
    renderSources([source('Aqueduct maintenance', 'INDEXING')])

    const listed = screen.getByRole('listitem')

    expect(spinnerIn(listed)).not.toBeNull()
    expect(within(listed).getByText('Indexing')).toBeDefined()
  })

  it('settles into a quiet check once the source is ready to be questioned', () => {
    renderSources([source('Aqueduct maintenance', 'READY')])

    const listed = screen.getByRole('listitem')

    expect(checkIn(listed)).not.toBeNull()
    expect(spinnerIn(listed)).toBeNull()
  })

  it('turns for none of a source that failed, which is not on its way anywhere', () => {
    renderSources([source('Aqueduct maintenance', 'FAILED')])

    const listed = screen.getByRole('listitem')

    expect(spinnerIn(listed)).toBeNull()
    expect(checkIn(listed)).toBeNull()
    expect(within(listed).getByText('Failed')).toBeDefined()
  })

  it('is spoken as it changes, for a reader who is not watching the pane', () => {
    renderSources([source('Aqueduct maintenance', 'INDEXING')])

    expect(screen.getByRole('list').closest('[aria-live="polite"]')).not.toBeNull()
  })

  it('is spoken from somewhere that was already there before the first source was', () => {
    // A region that arrives together with what it holds announces nothing, and a notebook with
    // nothing in it yet is exactly where the first source is about to be announced.
    renderSources([])

    expect(document.querySelector('[aria-live="polite"]')).not.toBeNull()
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
