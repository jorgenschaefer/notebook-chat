// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { standInForTheBrowsersModalDialogs, stopStandingInForThem } from '@/tests/modalDialog'
import { ConfirmDialog } from './confirmDialog'

const onConfirm = vi.fn()
const onClose = vi.fn()

function renderDialog(overrides: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  return render(
    <ConfirmDialog
      open
      title="Clear this conversation?"
      whatWillBeRemoved="Every question and answer in this notebook will be removed. Its sources are kept."
      confirmLabel="Clear conversation"
      confirming={false}
      refusal={null}
      onConfirm={onConfirm}
      onClose={onClose}
      {...overrides}
    />,
  )
}

const confirmButton = () => screen.getByRole('button', { name: 'Clear conversation' })
const cancelButton = () => screen.getByRole('button', { name: 'Cancel' })

beforeEach(() => {
  standInForTheBrowsersModalDialogs()
  onConfirm.mockReset()
  onClose.mockReset()
})

afterEach(() => {
  cleanup()
  stopStandingInForThem()
  vi.restoreAllMocks()
})

describe('a destructive action waiting to be confirmed', () => {
  it('names what will be removed rather than asking whether the reader is sure', () => {
    renderDialog()

    expect(
      screen.getByText(
        'Every question and answer in this notebook will be removed. Its sources are kept.',
      ),
    ).toBeDefined()
  })

  it('is opened as a modal, which is what traps focus and dims what is behind it', () => {
    const openedAsAModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')

    renderDialog()

    expect(openedAsAModal).toHaveBeenCalled()
  })

  it('is described by what will be removed, so it is read out with the question', () => {
    const { container } = renderDialog()
    const frame = container.querySelector('dialog')!

    expect(
      frame.querySelector(`#${CSS.escape(frame.getAttribute('aria-describedby')!)}`)?.textContent,
    ).toBe('Every question and answer in this notebook will be removed. Its sources are kept.')
  })

  it('is titled with the question it is putting', () => {
    renderDialog()

    expect(screen.getByRole('heading', { name: 'Clear this conversation?' })).toBeDefined()
  })

  it('carries the removal itself as its own button, named for what it does', () => {
    renderDialog()

    fireEvent.click(confirmButton())

    expect(onConfirm).toHaveBeenCalled()
  })

  it('is left by the way out, which removes nothing', () => {
    renderDialog()

    fireEvent.click(cancelButton())

    expect(onClose).toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('is left by Escape too, which the browser closes it with', () => {
    const { container } = renderDialog()

    fireEvent(container.querySelector('dialog')!, new Event('close'))

    expect(onClose).toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })
})

describe('a removal that has been asked for and is under way', () => {
  it('says so, and cannot be asked for a second time while it is', () => {
    renderDialog({ confirming: true })

    expect(confirmButton().hasAttribute('disabled')).toBe(true)
    expect(screen.getByText('Removing…')).toBeDefined()
  })
})

describe('a removal that did not happen', () => {
  it('says why, where the reader is looking, and leaves the way out open', () => {
    renderDialog({ refusal: 'No such notebook.' })

    expect(screen.getByRole('alert').textContent).toBe('No such notebook.')
    expect(cancelButton().hasAttribute('disabled')).toBe(false)
  })
})

describe('a dialog nobody has opened', () => {
  it('has nothing on the page to be pressed', () => {
    renderDialog({ open: false })

    expect(screen.queryByRole('button', { name: 'Clear conversation' })).toBeNull()
  })
})
