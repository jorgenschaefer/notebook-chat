// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListedSource, SourceStatus } from '@/lib/notebooks/notebookStore'
import { standInForTheBrowsersModalDialogs, stopStandingInForThem } from '@/tests/modalDialog'
import { deleteSourceFromBrowser } from './deleteSourceFromBrowser'
import { getSourcesInNotebookFromBrowser } from './getSourcesInNotebookFromBrowser'
import { NotebookPanes } from './notebookPanes'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('./getSourcesInNotebookFromBrowser', () => ({
  getSourcesInNotebookFromBrowser: vi.fn(),
}))
vi.mock('./deleteSourceFromBrowser', () => ({ deleteSourceFromBrowser: vi.fn() }))

const getSourcesInNotebookFromBrowserStub = vi.mocked(getSourcesInNotebookFromBrowser)
const deleteSourceFromBrowserStub = vi.mocked(deleteSourceFromBrowser)

function source(title: string, status: SourceStatus): ListedSource {
  return {
    id: title.toLowerCase().replaceAll(' ', '-'),
    title,
    kind: 'TEXT',
    status,
    errorMessage: null,
  }
}

const renderPanes = (sources: ListedSource[]) =>
  render(<NotebookPanes notebookId="aqueducts" sources={sources} conversation={[]} />)

/** Long enough for one more question to have been asked, and its answer to have been read. */
async function aCoupleOfSecondsPass(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000)
  })
}

const composer = () => screen.getByLabelText('Question')

beforeEach(() => {
  vi.useFakeTimers()
  // The pane holds the dialog a source is added from and the one a deletion is confirmed in, and
  // jsdom implements none of what a browser does with either.
  standInForTheBrowsersModalDialogs()
  deleteSourceFromBrowserStub.mockReset()
  deleteSourceFromBrowserStub.mockResolvedValue({ deleted: true })
  getSourcesInNotebookFromBrowserStub.mockReset()
  getSourcesInNotebookFromBrowserStub.mockResolvedValue({
    answered: false,
    worthAskingAgain: true,
  })
})

afterEach(() => {
  cleanup()
  stopStandingInForThem()
  vi.useRealTimers()
})

describe('the composer of a notebook whose first source is still on its way in', () => {
  it('cannot be typed in yet, because nothing has been indexed to answer from', () => {
    renderPanes([source('Aqueduct maintenance', 'INDEXING')])

    expect(composer()).toHaveProperty('disabled', true)
  })

  it('opens the moment that source is ready, without the page being opened again', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: true,
      sources: [source('Aqueduct maintenance', 'READY')],
    })
    renderPanes([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()

    // Both panes read one watch of the notebook's sources: a reader who has just seen a source
    // settle to ready would otherwise have to reload before they could ask anything of it.
    expect(screen.getByText('Ready')).toBeDefined()
    expect(composer()).toHaveProperty('disabled', false)
  })
})

describe('the two panes a notebook is read in', () => {
  // The conversation's heading is rendered by the conversation itself, where what hangs off it
  // acts on the turns it holds, while the pane around it is named by that heading. Asserted
  // here because the two are now in different files and only their meeting is visible.
  it('are each named by their own heading, so a reader can tell which is which', () => {
    renderPanes([source('Aqueduct maintenance', 'READY')])

    expect(screen.getByRole('region', { name: 'Sources' })).toBeDefined()
    expect(screen.getByRole('region', { name: 'Conversation' })).toBeDefined()
  })
})

describe('a notebook whose only ready source is deleted', () => {
  /** Through the menu on the row and the dialog it opens, as a reader deletes one. */
  async function deleteTheSource(title: string): Promise<void> {
    const listed = screen.getByText(title).closest('li')

    if (!listed) throw new Error(`${title} is not on the list`)

    fireEvent.click(within(listed).getByRole('button', { name: `Source actions for “${title}”` }))
    // The menu's, which is the only one on the page until the dialog it opens is on it.
    fireEvent.click(screen.getByRole('button', { name: 'Delete source' }))
    // And the dialog's, the menu having closed behind it.
    fireEvent.click(screen.getByRole('button', { name: 'Delete source' }))

    await act(async () => {})
  }

  it('leaves the reader on the list rather than at the top of the document', async () => {
    renderPanes([source('Aqueduct maintenance', 'READY'), source('Arch construction', 'READY')])

    await deleteTheSource('Arch construction')

    // The menu the reader pressed in went with its row, and the dialog hands focus back to what
    // opened it - which is no longer on the page.
    expect(document.activeElement).not.toBe(document.body)
  })

  it('takes it off the list and shuts the composer, both panes reading one watch', async () => {
    renderPanes([source('Aqueduct maintenance', 'READY')])

    await deleteTheSource('Aqueduct maintenance')

    expect(screen.queryByText('Aqueduct maintenance')).toBeNull()
    expect(composer()).toHaveProperty('disabled', true)
  })
})
