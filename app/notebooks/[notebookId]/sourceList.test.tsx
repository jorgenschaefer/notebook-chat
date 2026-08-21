// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListedSource, SourceStatus } from '@/lib/notebooks/notebookStore'
import { standInForTheBrowsersModalDialogs, stopStandingInForThem } from '@/tests/modalDialog'
import type { Removal } from '../askTheServerToRemove'
import { deleteSourceFromBrowser } from './deleteSourceFromBrowser'
import { SourceList } from './sourceList'

vi.mock('./deleteSourceFromBrowser', () => ({ deleteSourceFromBrowser: vi.fn() }))

const deleteSourceFromBrowserStub = vi.mocked(deleteSourceFromBrowser)

function source(
  title: string,
  status: SourceStatus,
  errorMessage: string | null = null,
): ListedSource {
  return {
    id: title.toLowerCase().replaceAll(' ', '-'),
    title,
    kind: 'TEXT',
    status,
    errorMessage,
  }
}

const onSourceDeleted = vi.fn()

const renderSources = (sources: ListedSource[]) =>
  render(<SourceList sources={sources} onSourceDeleted={onSourceDeleted} />)

/** The menu on one source's own row, which is where everything that acts on it hangs. */
function openTheMenuOn(title: string): void {
  const listed = screen.getByText(title).closest('li')

  if (!listed) throw new Error(`${title} is not on the list`)

  fireEvent.click(within(listed).getByRole('button', { name: `Source actions for “${title}”` }))
}

/** The one in the menu, which is the only one on the page while the dialog is closed. */
const theDeletionOnOffer = () => screen.getByRole('button', { name: 'Delete source' })

function askToDelete(title: string): void {
  openTheMenuOn(title)
  fireEvent.click(theDeletionOnOffer())
}

/** The confirming press, which is the button in the dialog rather than the one in the menu. */
function confirmTheDeletion(): void {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete source' }))
}

beforeEach(() => {
  standInForTheBrowsersModalDialogs()
  onSourceDeleted.mockReset()
  deleteSourceFromBrowserStub.mockReset()
  deleteSourceFromBrowserStub.mockResolvedValue({ removed: true })
})

afterEach(() => {
  cleanup()
  stopStandingInForThem()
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

describe('a source that failed', () => {
  it('says why, which is what its owner has to go on', () => {
    renderSources([
      source('Aqueduct maintenance', 'FAILED', 'We could not add this source after 5 attempts.'),
    ])

    expect(screen.getByText('We could not add this source after 5 attempts.')).toBeDefined()
  })

  it('can be deleted, which is the whole of the recovery there is', () => {
    renderSources([source('Aqueduct maintenance', 'FAILED', 'We could not add this source.')])

    openTheMenuOn('Aqueduct maintenance')

    expect(theDeletionOnOffer()).toBeDefined()
  })
})

describe('a source deleted from the list', () => {
  const listed = [source('Aqueduct maintenance', 'READY'), source('Arch construction', 'READY')]

  it('offers its own menu, named by the source so twenty rows are not twenty of one button', () => {
    renderSources(listed)

    expect(
      screen.getByRole('button', { name: 'Source actions for “Arch construction”' }),
    ).toBeDefined()
  })

  it('is confirmed first, and the dialog names the source rather than asking if you are sure', () => {
    renderSources(listed)

    askToDelete('Aqueduct maintenance')

    expect(within(screen.getByRole('dialog')).getByText(/Aqueduct maintenance/)).toBeDefined()
  })

  it('is not deleted by opening the dialog, which only asks', () => {
    renderSources(listed)

    askToDelete('Aqueduct maintenance')

    expect(deleteSourceFromBrowserStub).not.toHaveBeenCalled()
  })

  it('is deleted once confirmed, and it is the source the menu was opened on', async () => {
    renderSources(listed)

    askToDelete('Arch construction')
    confirmTheDeletion()

    await waitFor(() =>
      expect(deleteSourceFromBrowserStub).toHaveBeenCalledWith('arch-construction'),
    )
  })

  it('is reported gone to whoever holds the list, which is what takes it off the screen', async () => {
    renderSources(listed)

    askToDelete('Arch construction')
    confirmTheDeletion()

    await waitFor(() => expect(onSourceDeleted).toHaveBeenCalledWith('arch-construction'))
  })

  it('closes the dialog once it is gone, there being nothing left to confirm', async () => {
    renderSources(listed)

    askToDelete('Aqueduct maintenance')
    confirmTheDeletion()

    await waitFor(() => expect(screen.queryByRole('dialog')?.hasAttribute('open')).toBeFalsy())
  })

  it('puts the reader down on the list once the row they were standing on has gone', async () => {
    const shown = renderSources(listed)

    askToDelete('Arch construction')
    confirmTheDeletion()
    await waitFor(() => expect(onSourceDeleted).toHaveBeenCalled())

    // The list without that source, as whoever holds it renders it once told: the menu the
    // reader pressed in went with the row, so there is nobody left standing where they were.
    shown.rerender(<SourceList sources={[listed[0]]} onSourceDeleted={onSourceDeleted} />)

    expect(document.activeElement).toBe(shown.container.firstChild)
  })

  it('leaves the list even when the reader walked away before it landed', async () => {
    let itIsGone: (removal: Extract<Removal, { removed: true }>) => void = () => {}
    deleteSourceFromBrowserStub.mockReturnValue(
      new Promise((settle) => {
        itIsGone = settle
      }),
    )
    renderSources(listed)

    askToDelete('Arch construction')
    confirmTheDeletion()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    // Nothing calls the deletion back, so it lands on a reader who is no longer watching for it.
    // The source is gone from the notebook all the same, and a list still holding it would be a
    // list of something that is not there.
    await act(async () => {
      itIsGone({ removed: true })
    })

    expect(onSourceDeleted).toHaveBeenCalledWith('arch-construction')
  })

  it('says the deletion is under way, and takes no second press while it is', async () => {
    deleteSourceFromBrowserStub.mockReturnValue(new Promise(() => {}))
    renderSources(listed)

    askToDelete('Aqueduct maintenance')
    confirmTheDeletion()

    const asked = within(screen.getByRole('dialog'))

    await waitFor(() => expect(asked.getByText('Removing…')).toBeDefined())
    confirmTheDeletion()
    expect(deleteSourceFromBrowserStub).toHaveBeenCalledTimes(1)
  })
})

describe('a source the server would not delete', () => {
  beforeEach(() => {
    deleteSourceFromBrowserStub.mockResolvedValue({
      removed: false,
      message: 'This source could not be removed from the search index.',
    })
  })

  it('stays on the list, because it is still in the notebook', async () => {
    renderSources([source('Aqueduct maintenance', 'READY')])

    askToDelete('Aqueduct maintenance')
    confirmTheDeletion()

    await waitFor(() => expect(deleteSourceFromBrowserStub).toHaveBeenCalled())
    expect(onSourceDeleted).not.toHaveBeenCalled()
  })

  it('says why where the reader pressed, so it can be pressed again', async () => {
    renderSources([source('Aqueduct maintenance', 'READY')])

    askToDelete('Aqueduct maintenance')
    confirmTheDeletion()

    const asked = within(screen.getByRole('dialog'))

    await waitFor(() =>
      expect(
        asked.getByText('This source could not be removed from the search index.'),
      ).toBeDefined(),
    )
  })
})
