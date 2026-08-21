// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListedSource, SourceStatus } from '@/lib/notebooks/notebookStore'
import {
  getSourcesInNotebookFromBrowser,
  type SourcesInNotebookAnswer,
} from './getSourcesInNotebookFromBrowser'
import { SourceList } from './sourceList'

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

function renderSources(sources: ListedSource[]): string {
  const markup = renderToStaticMarkup(<SourceList notebookId="aqueducts" sources={sources} />)
  document.body.innerHTML = markup

  return markup
}

/** Long enough for one more question to have been asked, and its answer to have been read. */
async function aCoupleOfSecondsPass(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  getSourcesInNotebookFromBrowserStub.mockReset()
  getSourcesInNotebookFromBrowserStub.mockResolvedValue({
    answered: false,
    worthAskingAgain: true,
  })
})

afterEach(() => {
  cleanup()
  // What `renderSources` wrote is not React's to unmount, and a test that renders into the body
  // would otherwise find the last test's markup sitting beside its own.
  document.body.innerHTML = ''
  vi.useRealTimers()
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

describe('a source that is still on its way in', () => {
  it('reaches the reader as ready without the page being opened again', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: true,
      sources: [source('Aqueduct maintenance', 'READY')],
    })
    render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    expect(screen.getByText('Indexing')).toBeDefined()

    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledWith('aqueducts')
    expect(screen.getByText('Ready')).toBeDefined()
  })

  it('is asked after again and again for as long as it is still on its way', async () => {
    // The same answer every time, and the same list object with it: a watch that carried on only
    // because each answer arrived as a new object would stop dead on the first one that did not.
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: true,
      sources: [source('Aqueduct maintenance', 'INDEXING')],
    })
    render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'PENDING')]} />,
    )

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(3)
  })

  it('is asked after again after an answer that stumbled, which may well arrive next time', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: false,
      worthAskingAgain: true,
    })
    render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(2)
  })

  it('is asked after no more once the notebook itself is refused, session over or gone', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: false,
      worthAskingAgain: false,
    })
    render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Indexing')).toBeDefined()
  })

  it('is asked after again once a new list arrives, refused though the last one was', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: false,
      worthAskingAgain: false,
    })
    const { rerender } = render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    await aCoupleOfSecondsPass()
    rerender(
      <SourceList
        notebookId="aqueducts"
        sources={[source('Aqueduct maintenance', 'INDEXING'), source('Arch construction', 'PENDING')]}
      />,
    )
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(2)
  })

  it('is left showing what was last known when an answer does not arrive', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: false,
      worthAskingAgain: true,
    })
    render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    await aCoupleOfSecondsPass()

    expect(screen.getByText('Indexing')).toBeDefined()
  })
})

describe('a notebook with nothing left to wait for', () => {
  it('is asked after no more once every source has arrived or failed', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: true,
      sources: [source('Aqueduct maintenance', 'READY')],
    })
    render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
  })

  it('is not asked after at all when nothing was on its way to begin with', async () => {
    render(
      <SourceList
        notebookId="aqueducts"
        sources={[source('Aqueduct maintenance', 'READY'), source('Arch construction', 'FAILED')]}
      />,
    )

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).not.toHaveBeenCalled()
  })
})

describe('a question left unanswered while the reader carries on', () => {
  /** A question that will not be answered until the test says so. */
  function askedAndUnanswered(): (answer: SourcesInNotebookAnswer) => Promise<void> {
    let answer: (given: SourcesInNotebookAnswer) => void = () => {}

    getSourcesInNotebookFromBrowserStub.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      }),
    )

    return async (given) => {
      await act(async () => {
        answer(given)
      })
    }
  }

  it('is waited for rather than asked again on the clock regardless', async () => {
    askedAndUnanswered()
    render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
  })

  it('is dropped when it is answered after the reader has left the pane', async () => {
    const answerIt = askedAndUnanswered()
    const { unmount } = render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    await aCoupleOfSecondsPass()
    unmount()
    await answerIt({ answered: true, sources: [source('Aqueduct maintenance', 'INDEXING')] })
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
  })

  it('is dropped when it is answered about a list the reader has already moved past', async () => {
    const answerIt = askedAndUnanswered()
    const { rerender } = render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'INDEXING')]} />,
    )

    await aCoupleOfSecondsPass()
    rerender(
      <SourceList
        notebookId="aqueducts"
        sources={[source('Aqueduct maintenance', 'INDEXING'), source('Arch construction', 'PENDING')]}
      />,
    )
    // Answered about the notebook as it was before the source was added, and so knowing nothing
    // of it: the reader would watch a source they just added disappear for a couple of seconds.
    await answerIt({ answered: true, sources: [source('Aqueduct maintenance', 'INDEXING')] })

    expect(screen.getByText('Arch construction')).toBeDefined()
  })
})

describe('a source added to a notebook whose sources had all arrived', () => {
  it('is shown by the render that brought it, and asked after from there', async () => {
    const { rerender } = render(
      <SourceList notebookId="aqueducts" sources={[source('Aqueduct maintenance', 'READY')]} />,
    )

    // What a fresh render from the server looks like from in here: the list it was given
    // changes, and it is newer than anything asked for against the render before it.
    rerender(
      <SourceList
        notebookId="aqueducts"
        sources={[source('Aqueduct maintenance', 'READY'), source('Arch construction', 'PENDING')]}
      />,
    )

    expect(screen.getByText('Arch construction')).toBeDefined()

    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledWith('aqueducts')
  })
})
