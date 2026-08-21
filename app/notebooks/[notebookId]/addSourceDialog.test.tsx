// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { standInForTheBrowsersModalDialogs, stopStandingInForThem } from '@/tests/modalDialog'
import { addPastedTextSourceFromBrowser } from './addPastedTextSourceFromBrowser'
import { AddSourceDialog } from './addSourceDialog'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('./addPastedTextSourceFromBrowser', () => ({
  addPastedTextSourceFromBrowser: vi.fn(),
}))

const addPastedTextSourceFromBrowserStub = vi.mocked(addPastedTextSourceFromBrowser)

beforeEach(() => {
  standInForTheBrowsersModalDialogs()
  // Watched on top of the stand-in, because that it opens *modally* is the property below - and
  // a dialog merely shown would leave what is behind it reachable while looking the same here.
  vi.spyOn(HTMLDialogElement.prototype, 'showModal')
  addPastedTextSourceFromBrowserStub.mockReset()
  addPastedTextSourceFromBrowserStub.mockResolvedValue({ added: true, sourceId: 'the-new-source' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  stopStandingInForThem()
})

const openTheDialog = () => fireEvent.click(screen.getByRole('button', { name: 'Add source' }))

const chooseTheUploadTab = () =>
  fireEvent.click(screen.getByRole('tab', { name: 'Upload PDF' }))

function pasteASource() {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Aqueduct maintenance' } })
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Laid in courses.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add to notebook' }))
}

describe('adding a source to a notebook', () => {
  it('is offered on the notebook itself, as the one way in', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    expect(screen.getByRole('button', { name: 'Add source' })).toBeDefined()
  })

  it('asks for nothing until it is asked for, so the notebook is not a form', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    expect(screen.queryByLabelText('Text')).toBeNull()
  })

  it('opens modally, which is what puts what is behind it out of reach', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()

    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled()
  })

  it('opens onto the paste-text form, for the notebook it was opened on', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()

    expect(screen.getByLabelText('Text')).toBeDefined()
  })
})

describe('the kinds of source a notebook takes', () => {
  it('are tabs, one for each way a source gets in', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()

    const tabs = screen.getByRole('tablist')

    expect(within(tabs).getByRole('tab', { name: 'Paste text' })).toBeDefined()
    expect(within(tabs).getByRole('tab', { name: 'Upload PDF' })).toBeDefined()
  })

  it('open on the one they name, which is what a reader is then typing into', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()

    const pasting = screen.getByRole('tab', { name: 'Paste text' })

    expect(pasting.getAttribute('aria-selected')).toBe('true')
    expect(within(screen.getByRole('tabpanel', { name: 'Paste text' })).getByLabelText('Text'))
      .toBeDefined()
  })

  it('show the one that is chosen, and only that one', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()
    chooseTheUploadTab()

    expect(screen.getByRole('tab', { name: 'Upload PDF' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    expect(screen.getByRole('tab', { name: 'Paste text' }).getAttribute('aria-selected')).toBe(
      'false',
    )
    expect(within(screen.getByRole('tabpanel', { name: 'Upload PDF' })).getByLabelText('PDF'))
      .toBeDefined()
    expect(screen.queryByLabelText('Text')).toBeNull()
  })

  it('point the reader at a panel that is on the page, which only the chosen one has', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()

    const controlled = screen
      .getAllByRole('tab')
      .map((tab) => tab.getAttribute('aria-controls'))
      .filter((id) => id !== null)

    expect(controlled).toHaveLength(1)
    expect(document.getElementById(controlled[0])).not.toBeNull()
  })

  it('are stepped between more than once, so neither is a door that shuts behind it', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()
    chooseTheUploadTab()
    fireEvent.click(screen.getByRole('tab', { name: 'Paste text' }))

    expect(screen.getByLabelText('Text')).toBeDefined()
    expect(screen.queryByLabelText('PDF')).toBeNull()
  })

  it('open on the paste tab again next time, rather than on whatever was chosen last', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()
    chooseTheUploadTab()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    openTheDialog()

    expect(screen.getByLabelText('Text')).toBeDefined()
  })
})

describe('a dialog the reader is finished with', () => {
  it('closes once the source is added, since what changed is the notebook behind it', async () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()
    pasteASource()

    await waitFor(() => expect(screen.queryByLabelText('Text')).toBeNull())
  })

  it('closes when it is dismissed, having added nothing', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByLabelText('Text')).toBeNull()
    expect(addPastedTextSourceFromBrowserStub).not.toHaveBeenCalled()
  })

  it('closes when the browser closes it, which is what Escape does', () => {
    const { container } = render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()
    fireEvent(container.querySelector('dialog')!, new Event('close'))

    expect(screen.queryByLabelText('Text')).toBeNull()
  })

  it('opens again on an empty form, rather than on what was typed last time', async () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'a half-finished paste' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    openTheDialog()

    expect(screen.getByLabelText('Text')).toHaveProperty('value', '')
  })
})
