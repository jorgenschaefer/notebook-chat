// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListedSource, SourceStatus } from '@/lib/notebooks/notebookStore'
import { getSourcesInNotebookFromBrowser } from './getSourcesInNotebookFromBrowser'
import { NotebookPanes } from './notebookPanes'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('./getSourcesInNotebookFromBrowser', () => ({
  getSourcesInNotebookFromBrowser: vi.fn(),
}))

const getSourcesInNotebookFromBrowserStub = vi.mocked(getSourcesInNotebookFromBrowser)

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
  // The pane holds the dialog a source is added from, and jsdom implements neither of the two
  // calls that open and shut one.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false
  }
  getSourcesInNotebookFromBrowserStub.mockReset()
  getSourcesInNotebookFromBrowserStub.mockResolvedValue({
    answered: false,
    worthAskingAgain: true,
  })
})

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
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
