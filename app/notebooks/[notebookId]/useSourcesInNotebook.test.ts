// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListedSource, SourceStatus } from '@/lib/notebooks/notebookStore'
import {
  getSourcesInNotebookFromBrowser,
  type SourcesInNotebookAnswer,
} from './getSourcesInNotebookFromBrowser'
import { useSourcesInNotebook } from './useSourcesInNotebook'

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

/** The watch as a pane holds it: the list the server rendered, and what it becomes. */
const watch = (asTheServerRenderedThem: ListedSource[]) =>
  renderHook(
    ({ sources }: { sources: ListedSource[] }) => useSourcesInNotebook('aqueducts', sources),
    { initialProps: { sources: asTheServerRenderedThem } },
  )

/** What is being shown, said as a title and how far it has got. */
const shown = (sources: ListedSource[]) =>
  sources.map(({ title, status }) => [title, status])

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
  vi.useRealTimers()
})

describe('a source that is still on its way in', () => {
  it('reaches the reader as ready without the page being opened again', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: true,
      sources: [source('Aqueduct maintenance', 'READY')],
    })
    const watched = watch([source('Aqueduct maintenance', 'INDEXING')])

    expect(shown(watched.result.current.sources)).toEqual([['Aqueduct maintenance', 'INDEXING']])

    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledWith('aqueducts')
    expect(shown(watched.result.current.sources)).toEqual([['Aqueduct maintenance', 'READY']])
  })

  it('is asked after again and again for as long as it is still on its way', async () => {
    // The same answer every time, and the same list object with it: a watch that carried on only
    // because each answer arrived as a new object would stop dead on the first one that did not.
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: true,
      sources: [source('Aqueduct maintenance', 'INDEXING')],
    })
    watch([source('Aqueduct maintenance', 'PENDING')])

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
    watch([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(2)
  })

  it('is asked after no more once the notebook itself is refused, session over or gone', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: false,
      worthAskingAgain: false,
    })
    const watched = watch([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
    expect(shown(watched.result.current.sources)).toEqual([['Aqueduct maintenance', 'INDEXING']])
  })

  it('is asked after again once a new list arrives, refused though the last one was', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: false,
      worthAskingAgain: false,
    })
    const watched = watch([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()
    watched.rerender({
      sources: [
        source('Aqueduct maintenance', 'INDEXING'),
        source('Arch construction', 'PENDING'),
      ],
    })
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(2)
  })

  it('is left showing what was last known when an answer does not arrive', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: false,
      worthAskingAgain: true,
    })
    const watched = watch([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()

    expect(shown(watched.result.current.sources)).toEqual([['Aqueduct maintenance', 'INDEXING']])
  })
})

describe('a notebook with nothing left to wait for', () => {
  it('is asked after no more once every source has arrived or failed', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: true,
      sources: [source('Aqueduct maintenance', 'READY')],
    })
    watch([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
  })

  it('is not asked after at all when nothing was on its way to begin with', async () => {
    watch([source('Aqueduct maintenance', 'READY'), source('Arch construction', 'FAILED')])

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
    watch([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
  })

  it('is dropped when it is answered after the reader has left the pane', async () => {
    const answerIt = askedAndUnanswered()
    const watched = watch([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()
    watched.unmount()
    await answerIt({ answered: true, sources: [source('Aqueduct maintenance', 'INDEXING')] })
    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledTimes(1)
  })

  it('is dropped when it is answered about a list the reader has already moved past', async () => {
    const answerIt = askedAndUnanswered()
    const watched = watch([source('Aqueduct maintenance', 'INDEXING')])

    await aCoupleOfSecondsPass()
    watched.rerender({
      sources: [
        source('Aqueduct maintenance', 'INDEXING'),
        source('Arch construction', 'PENDING'),
      ],
    })
    // Answered about the notebook as it was before the source was added, and so knowing nothing
    // of it: the reader would watch a source they just added disappear for a couple of seconds.
    await answerIt({ answered: true, sources: [source('Aqueduct maintenance', 'INDEXING')] })

    expect(shown(watched.result.current.sources)).toEqual([
      ['Aqueduct maintenance', 'INDEXING'],
      ['Arch construction', 'PENDING'],
    ])
  })
})

describe('a source added to a notebook whose sources had all arrived', () => {
  it('is shown by the render that brought it, and asked after from there', async () => {
    const watched = watch([source('Aqueduct maintenance', 'READY')])

    // What a fresh render from the server looks like from in here: the list it was given
    // changes, and it is newer than anything asked for against the render before it.
    watched.rerender({
      sources: [source('Aqueduct maintenance', 'READY'), source('Arch construction', 'PENDING')],
    })

    expect(shown(watched.result.current.sources)).toEqual([
      ['Aqueduct maintenance', 'READY'],
      ['Arch construction', 'PENDING'],
    ])

    await aCoupleOfSecondsPass()

    expect(getSourcesInNotebookFromBrowserStub).toHaveBeenCalledWith('aqueducts')
  })
})

describe('a source deleted from the notebook', () => {
  it('is taken off the list, the page never having been opened again', () => {
    const watched = watch([
      source('Aqueduct maintenance', 'READY'),
      source('Arch construction', 'READY'),
    ])

    act(() => {
      watched.result.current.forgetDeletedSource('arch-construction')
    })

    expect(shown(watched.result.current.sources)).toEqual([['Aqueduct maintenance', 'READY']])
  })

  it('leaves the rest of the list watching, one of them being still on its way in', async () => {
    getSourcesInNotebookFromBrowserStub.mockResolvedValue({
      answered: true,
      sources: [source('Aqueduct maintenance', 'READY')],
    })
    const watched = watch([
      source('Aqueduct maintenance', 'INDEXING'),
      source('Arch construction', 'FAILED'),
    ])

    act(() => {
      watched.result.current.forgetDeletedSource('arch-construction')
    })
    await aCoupleOfSecondsPass()

    expect(shown(watched.result.current.sources)).toEqual([['Aqueduct maintenance', 'READY']])
  })
})
