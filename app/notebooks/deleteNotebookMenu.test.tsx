// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { standInForTheBrowsersModalDialogs, stopStandingInForThem } from '@/tests/modalDialog'
import type { Removal } from './askTheServerToRemove'
import { deleteNotebookFromBrowser } from './deleteNotebookFromBrowser'
import { DeleteNotebookMenu } from './deleteNotebookMenu'
import { theNotebooksOwnPage } from './theNotebooksOwnPage'

vi.mock('./deleteNotebookFromBrowser', () => ({ deleteNotebookFromBrowser: vi.fn() }))

const replace = vi.fn()
const refresh = vi.fn()

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh }) }))

const deleteNotebookFromBrowserStub = vi.mocked(deleteNotebookFromBrowser)

const notebook = { id: 'roman-aqueducts', title: 'Roman aqueducts' }

/**
 * Puts the reader on a page. Where they are standing when the deletion lands is what decides
 * whether it moves them, and a deletion outlives the dialog it was confirmed in - so a test says
 * this both before confirming and again for wherever the reader went while it was out.
 */
function theReaderIsOn(page: string): void {
  window.history.replaceState({}, '', page)
}

const renderTheMenu = () => render(<DeleteNotebookMenu notebook={notebook} />)

/** The menu on the notebook itself, which is where everything that acts on it hangs. */
function openTheMenu(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Notebook actions for “Roman aqueducts”' }))
}

/** The one in the menu, which is the only one on the page while the dialog is closed. */
const theDeletionOnOffer = () => screen.getByRole('button', { name: 'Delete notebook' })

function askToDelete(): void {
  openTheMenu()
  fireEvent.click(theDeletionOnOffer())
}

/** The confirming press, which is the button in the dialog rather than the one in the menu. */
function confirmTheDeletion(): void {
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete notebook' }),
  )
}

/**
 * A deletion that has been asked for and not yet answered, so that a test can have it land after
 * the reader has walked away from the dialog that asked for it.
 */
function aDeletionStillOut(): (removal: Removal) => void {
  let answer: (removal: Removal) => void = () => {}

  deleteNotebookFromBrowserStub.mockReturnValue(
    new Promise((settle) => {
      answer = settle
    }),
  )

  return (removal) => answer(removal)
}

beforeEach(() => {
  standInForTheBrowsersModalDialogs()
  // The one page a deleted notebook leaves nothing behind on, and so the one a reader is moved
  // off. Derived the way the menu derives it, so that the two stay in step wherever the route
  // goes - the address itself is spelled out where the card's link and the push after creating a
  // notebook are asserted, not here.
  theReaderIsOn(theNotebooksOwnPage(notebook.id))
  replace.mockReset()
  refresh.mockReset()
  deleteNotebookFromBrowserStub.mockReset()
  deleteNotebookFromBrowserStub.mockResolvedValue({ removed: true })
})

afterEach(() => {
  cleanup()
  stopStandingInForThem()
})

describe('what can be done to a notebook', () => {
  it('is offered in a menu named for that notebook, there being one on every card', () => {
    renderTheMenu()

    expect(
      screen.getByRole('button', { name: 'Notebook actions for “Roman aqueducts”' }),
    ).toBeDefined()
  })

  it('is deleting it, and is not offered until the menu is opened', () => {
    renderTheMenu()

    expect(screen.queryByRole('button', { name: 'Delete notebook' })).toBeNull()

    openTheMenu()

    expect(theDeletionOnOffer()).toBeDefined()
  })
})

describe('deleting a notebook', () => {
  it('is confirmed first, in a dialog that names the notebook and what goes with it', () => {
    renderTheMenu()

    expect(screen.queryByRole('dialog')).toBeNull()

    askToDelete()

    const dialog = screen.getByRole('dialog')

    expect(within(dialog).getByText(/Roman aqueducts/)).toBeDefined()
    expect(dialog.textContent).toMatch(/sources/i)
    expect(dialog.textContent).toMatch(/conversation/i)
  })

  it('removes nothing until the reader confirms it', () => {
    renderTheMenu()

    askToDelete()

    expect(deleteNotebookFromBrowserStub).not.toHaveBeenCalled()
  })

  it('removes nothing at all when the reader backs out of the dialog', () => {
    renderTheMenu()
    askToDelete()

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    expect(deleteNotebookFromBrowserStub).not.toHaveBeenCalled()
  })

  it('asks for that notebook once the reader has confirmed it', async () => {
    renderTheMenu()
    askToDelete()

    confirmTheDeletion()

    await waitFor(() =>
      expect(deleteNotebookFromBrowserStub).toHaveBeenCalledWith('roman-aqueducts'),
    )
  })
})

describe('a notebook that has been deleted', () => {
  it('leaves its reader on the list of notebooks, there being no notebook to stand in', async () => {
    renderTheMenu()
    askToDelete()

    confirmTheDeletion()

    // Replaced rather than pushed: the notebook that was open is not somewhere Back should
    // return to, there being nothing there to render.
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/notebooks'))
  })

  it('is off the list the reader lands on, which the server renders afresh', async () => {
    renderTheMenu()
    askToDelete()

    confirmTheDeletion()

    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('closes the dialog once the notebook is gone, there being nothing left to confirm', async () => {
    renderTheMenu()
    askToDelete()

    confirmTheDeletion()

    await waitFor(() => expect(screen.queryByRole('dialog')?.hasAttribute('open')).toBeFalsy())
  })

  it('takes its reader off it even when they walked away before it landed', async () => {
    const itIsGone = aDeletionStillOut()
    renderTheMenu()

    askToDelete()
    confirmTheDeletion()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    // Nothing calls the deletion back, so it lands on a reader who is no longer watching for it.
    // The notebook is gone all the same, and what they are looking at is a page with nothing
    // behind it any more.
    await act(async () => {
      itIsGone({ removed: true })
    })

    expect(replace).toHaveBeenCalledWith('/notebooks')
  })

  it('moves nowhere the reader who deleted it from the list, that being where they already are', async () => {
    theReaderIsOn('/notebooks')
    renderTheMenu()

    askToDelete()
    confirmTheDeletion()

    // The list is refreshed after the reader has been put wherever they belong, so waiting on it
    // is waiting for the deletion to have landed and had its say about where that is.
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    // The card is on the list rather than on the notebook's own page, so there is nothing here to
    // take the reader off - the list loses the card without going anywhere.
    expect(replace).not.toHaveBeenCalled()
  })

  it('is off the list all the same, nobody having to be there for it to have gone', async () => {
    theReaderIsOn('/notebooks')
    const itIsGone = aDeletionStillOut()
    renderTheMenu()

    askToDelete()
    confirmTheDeletion()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    await act(async () => {
      itIsGone({ removed: true })
    })

    expect(refresh).toHaveBeenCalled()
  })

  it('moves nobody who has gone on to another notebook since confirming it', async () => {
    const itIsGone = aDeletionStillOut()
    renderTheMenu()

    askToDelete()
    confirmTheDeletion()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    // Off the notebook they deleted and into another one while the deletion is still out: what
    // they are reading now has nothing to do with the notebook that went.
    theReaderIsOn(theNotebooksOwnPage('carthaginian-harbours'))

    await act(async () => {
      itIsGone({ removed: true })
    })

    expect(replace).not.toHaveBeenCalled()
  })

  it('says the deletion is under way, and takes no second press while it is', async () => {
    deleteNotebookFromBrowserStub.mockReturnValue(new Promise(() => {}))
    renderTheMenu()
    askToDelete()

    confirmTheDeletion()

    const asked = within(screen.getByRole('dialog'))

    await waitFor(() => expect(asked.getByText('Removing…')).toBeDefined())
    confirmTheDeletion()
    expect(deleteNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
  })

  it('opens ready to be pressed after an attempt the reader walked away from, not still working', () => {
    deleteNotebookFromBrowserStub.mockReturnValue(new Promise(() => {}))
    renderTheMenu()
    askToDelete()
    confirmTheDeletion()

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    askToDelete()

    const asked = within(screen.getByRole('dialog'))

    expect(asked.queryByText('Removing…')).toBeNull()
    expect(asked.getByRole('button', { name: 'Delete notebook' }).hasAttribute('disabled')).toBe(
      false,
    )
  })
})

describe('a notebook the server would not delete', () => {
  beforeEach(() => {
    deleteNotebookFromBrowserStub.mockResolvedValue({
      removed: false,
      message: 'This notebook could not be removed from the search index.',
    })
  })

  it('says why where the reader is already looking, rather than closing on them', async () => {
    renderTheMenu()
    askToDelete()

    confirmTheDeletion()

    await waitFor(() =>
      expect(
        within(screen.getByRole('dialog')).getByText(
          'This notebook could not be removed from the search index.',
        ),
      ).toBeDefined(),
    )
  })

  it('leaves the reader where they are, the notebook still being there to read', async () => {
    renderTheMenu()
    askToDelete()

    confirmTheDeletion()

    await waitFor(() => expect(deleteNotebookFromBrowserStub).toHaveBeenCalled())
    expect(replace).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('can be asked for again without finding the way back through the menu', async () => {
    renderTheMenu()
    askToDelete()

    confirmTheDeletion()
    await waitFor(() => expect(deleteNotebookFromBrowserStub).toHaveBeenCalledTimes(1))
    confirmTheDeletion()

    await waitFor(() => expect(deleteNotebookFromBrowserStub).toHaveBeenCalledTimes(2))
  })

  it('greets the next dialog with nothing of what went wrong in this one', async () => {
    renderTheMenu()
    askToDelete()
    confirmTheDeletion()
    await waitFor(() => expect(deleteNotebookFromBrowserStub).toHaveBeenCalled())

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    askToDelete()

    expect(
      within(screen.getByRole('dialog')).queryByText(
        'This notebook could not be removed from the search index.',
      ),
    ).toBeNull()
  })

  it('opens on a fresh dialog, rather than on a refusal from an attempt that was walked away from', async () => {
    const refuse = aDeletionStillOut()
    renderTheMenu()

    askToDelete()
    confirmTheDeletion()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    askToDelete()

    // The abandoned attempt lands while the reader is looking at the dialog they opened after
    // it: what it has to say about itself is about a dialog that is no longer there.
    await act(async () => {
      refuse({ removed: false, message: 'This notebook could not be deleted.' })
    })

    expect(within(screen.getByRole('dialog')).queryByRole('alert')).toBeNull()
  })
})
