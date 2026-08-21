// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPastedTextSourceFromBrowser } from './addPastedTextSourceFromBrowser'
import { AddSourceDialog } from './addSourceDialog'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('./addPastedTextSourceFromBrowser', () => ({
  addPastedTextSourceFromBrowser: vi.fn(),
}))

const addPastedTextSourceFromBrowserStub = vi.mocked(addPastedTextSourceFromBrowser)

const showModal = vi.fn()

beforeEach(() => {
  // jsdom carries the element and none of its modal behaviour, which is the browser's. Standing
  // in for it takes more than an empty function: it is the `open` attribute that decides whether
  // anything inside the dialog counts as on the page at all, so a stub that never sets one hides
  // the whole dialog from every query below.
  showModal.mockReset()
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    showModal()
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return

    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
  addPastedTextSourceFromBrowserStub.mockReset()
  addPastedTextSourceFromBrowserStub.mockResolvedValue({ added: true, sourceId: 'the-new-source' })
})

afterEach(() => {
  cleanup()
  // Put back the way jsdom had it, which is without either of them at all.
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

const openTheDialog = () => fireEvent.click(screen.getByRole('button', { name: 'Add source' }))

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

    expect(showModal).toHaveBeenCalled()
  })

  it('opens onto the paste-text form, for the notebook it was opened on', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()

    expect(screen.getByLabelText('Text')).toBeDefined()
  })
})

describe('the kinds of source a notebook takes', () => {
  it('are tabs, so a second kind arrives beside this one rather than in place of it', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()

    const tabs = screen.getByRole('tablist')

    expect(within(tabs).getByRole('tab', { name: 'Paste text' })).toBeDefined()
  })

  it('open on the one they name, which is what a reader is then typing into', () => {
    render(<AddSourceDialog notebookId="aqueducts" />)

    openTheDialog()

    const pasting = screen.getByRole('tab', { name: 'Paste text' })

    expect(pasting.getAttribute('aria-selected')).toBe('true')
    expect(within(screen.getByRole('tabpanel', { name: 'Paste text' })).getByLabelText('Text'))
      .toBeDefined()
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
