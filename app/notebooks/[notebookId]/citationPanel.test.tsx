// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NumberedCitation } from '@/lib/chat/citationMarkers'
import type { Citation } from '@/lib/notebooks/notebookStore'
import { standInForTheBrowsersModalDialogs, stopStandingInForThem } from '@/tests/modalDialog'
import { CitationPanel } from './citationPanel'
import { getSourceTextFromBrowser } from './getSourceTextFromBrowser'

vi.mock('./getSourceTextFromBrowser', () => ({ getSourceTextFromBrowser: vi.fn() }))

const getSourceTextFromBrowserStub = vi.mocked(getSourceTextFromBrowser)

const THE_STORED_TEXT =
  'Frontinus took charge in 97. The arches of the Aqua Claudia were laid in courses of tufa.'

const aCitation = (overrides: Partial<Citation> = {}): Citation => ({
  id: 'the-citation',
  source: { id: 'src-notes', title: 'Aqueduct maintenance', kind: 'TEXT' },
  pageNumber: null,
  citedText: 'were laid in courses of tufa',
  startIndex: 0,
  endIndex: 40,
  ...overrides,
})

const openOn = (citation: Citation, number = 3) =>
  render(<CitationPanel opened={{ number, citation } as NumberedCitation} onClose={() => {}} />)

const panel = () => screen.getByRole('dialog')

beforeEach(() => {
  getSourceTextFromBrowserStub.mockReset()
  getSourceTextFromBrowserStub.mockResolvedValue({ id: 'src-notes', textBody: THE_STORED_TEXT })
  standInForTheBrowsersModalDialogs()
})

afterEach(() => {
  cleanup()
  stopStandingInForThem()
})

describe('a citation opened on a pasted source', () => {
  it('names the source it points at, by the title its owner gave it', () => {
    openOn(aCitation())

    expect(screen.getByText('Aqueduct maintenance')).toBeDefined()
  })

  it('shows the passage inside the text the source stored', async () => {
    openOn(aCitation())

    // Split across three elements, because the passage inside it is marked: what a reader sees
    // is the stored text whole, with the sentence they clicked standing out within it.
    await waitFor(() => {
      expect(screen.getByRole('mark').textContent).toBe('were laid in courses of tufa')
    })
    expect(panel().textContent).toContain(THE_STORED_TEXT)
  })

  it('shows no page, because a pasted source has none to show', () => {
    openOn(aCitation())

    expect(panel().textContent).not.toMatch(/page/i)
  })

  it('shows the passage on its own when it is nowhere in the stored text', async () => {
    openOn(aCitation({ citedText: 'a passage the chunking rewrote' }))

    await waitFor(() => {
      expect(screen.getByText('a passage the chunking rewrote')).toBeDefined()
    })
    expect(panel().textContent).not.toContain('Frontinus took charge in 97.')
  })

  it('shows the passage on its own when the stored text never came back', async () => {
    getSourceTextFromBrowserStub.mockResolvedValue(null)

    openOn(aCitation())

    await waitFor(() => {
      expect(screen.getByText('were laid in courses of tufa')).toBeDefined()
    })
  })
})

describe('a citation opened on a PDF source', () => {
  const onAPdf = aCitation({
    source: { id: 'src-book', title: 'Frontinus.pdf', kind: 'PDF' },
    pageNumber: 16,
  })

  it('shows the page exactly as it came back, with nothing added to it', () => {
    openOn(onAPdf)

    expect(screen.getByText(/\b16\b/)).toBeDefined()
    expect(panel().textContent).not.toMatch(/\b(15|17)\b/)
  })

  it('says the page is where the passage begins, not where the claim sits', () => {
    openOn(onAPdf)

    expect(panel().textContent).toMatch(/begins/i)
  })

  it('shows the cited passage, and asks for no text to put it in', () => {
    openOn(onAPdf)

    expect(screen.getByText('were laid in courses of tufa')).toBeDefined()
    expect(getSourceTextFromBrowserStub).not.toHaveBeenCalled()
  })

  it('renders no document, because the file is never served back to a browser', () => {
    openOn(onAPdf)

    expect(panel().querySelector('iframe, embed, object')).toBeNull()
  })
})

describe('a citation whose source has since been deleted', () => {
  const onADeletedSource = aCitation({ source: null })

  it('still shows the passage that was written down with it', () => {
    openOn(onADeletedSource)

    expect(screen.getByText('were laid in courses of tufa')).toBeDefined()
  })

  it('says the source is gone rather than naming one', () => {
    openOn(onADeletedSource)

    expect(panel().textContent).toMatch(/removed/i)
  })

  it('offers no way through to it, and does not go looking for its text', () => {
    openOn(onADeletedSource)

    expect(getSourceTextFromBrowserStub).not.toHaveBeenCalled()
    expect(panel().textContent).not.toContain('Aqueduct maintenance')
  })
})

describe('a citation opened while another is already open', () => {
  it('reads its own passage against its own source, never the one opened before it', async () => {
    const { rerender } = openOn(aCitation())

    await waitFor(() => {
      expect(screen.getByRole('mark').textContent).toBe('were laid in courses of tufa')
    })

    rerender(
      <CitationPanel
        opened={{
          number: 2,
          citation: aCitation({
            source: { id: 'src-book', title: 'Frontinus.pdf', kind: 'PDF' },
            pageNumber: 16,
            citedText: 'The arches of the Aqua Claudia',
          }),
        }}
        onClose={() => {}}
      />,
    )

    // The PDF has no stored text of its own, so the passage stands alone: the pasted source's
    // body sitting around it would be another source's words presented as this one's.
    expect(panel().textContent).not.toContain('Frontinus took charge in 97.')
    expect(screen.getByRole('mark').textContent).toBe('The arches of the Aqua Claudia')
  })
})

describe('the panel itself', () => {
  it('is not there at all until a citation is opened', () => {
    render(<CitationPanel opened={null} onClose={() => {}} />)

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is closed rather than torn out, which is what hands focus back to the marker', () => {
    const { rerender } = openOn(aCitation())

    rerender(<CitationPanel opened={null} onClose={() => {}} />)

    // A dialog removed from the page is not a dialog that closed: the browser restores focus to
    // whatever opened it as part of closing, and never gets the chance if the node has gone.
    const frame = document.querySelector('dialog')

    expect(frame).not.toBeNull()
    expect(frame?.open).toBe(false)
  })

  it('is titled by the number of the marker that opened it', () => {
    openOn(aCitation(), 3)

    expect(screen.getByRole('dialog', { name: /citation 3/i })).toBeDefined()
  })

  it('can be closed, which is what puts the reader back where they were', () => {
    const close = vi.fn()
    render(<CitationPanel opened={{ number: 1, citation: aCitation() }} onClose={close} />)

    screen.getByRole('button', { name: /close/i }).click()

    expect(close).toHaveBeenCalled()
  })
})
