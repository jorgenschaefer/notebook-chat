'use client'

import { useEffect, useState } from 'react'
import type { ListedSource } from '@/lib/notebooks/notebookStore'
import { isStillOnItsWay } from '@/lib/sources/sourceStatus'
import { getSourcesInNotebookFromBrowser } from './getSourcesInNotebookFromBrowser'

/** A notebook's sources as they are being shown, and the one change a reader makes to them. */
export interface WatchedSources {
  sources: ListedSource[]
  /** That source is gone from the notebook, so it goes from the list without being asked after. */
  forgetDeletedSource: (sourceId: string) => void
}

/**
 * How long a reader waits between one answer about a notebook's sources and the next question.
 * Short enough that a source arriving is watched rather than waited for, and long enough that
 * watching one costs a handful of small reads a minute.
 */
const BETWEEN_AN_ANSWER_AND_THE_NEXT_QUESTION_MS = 2000

/**
 * A notebook's sources as they arrive: the list the server rendered, kept up to date by asking
 * after it while any source is still on its way in, and by being told when one is deleted.
 *
 * The asking stops when there is nothing left to wait for, and when there is nobody left to ask -
 * a reader whose session is over, or a notebook that has gone, will not be answered by trying
 * again. A list from a later render puts a stop to all of it and starts afresh: it is newer than
 * anything an earlier question can come back with, which is how a source just added stays on the
 * list and how the asking resumes once it has.
 */
export function useSourcesInNotebook(
  notebookId: string,
  asTheServerRenderedThem: ListedSource[],
): WatchedSources {
  const [sources, setSources] = useState(asTheServerRenderedThem)
  const [rendered, setRendered] = useState(asTheServerRenderedThem)

  if (rendered !== asTheServerRenderedThem) {
    setRendered(asTheServerRenderedThem)
    setSources(asTheServerRenderedThem)
  }

  useEffect(() => {
    if (!sources.some(({ status }) => isStillOnItsWay(status))) return

    let stopped = false
    let waiting: ReturnType<typeof setTimeout>

    // Asked again a while after the last answer, rather than on the clock whatever happened: a
    // slow answer would otherwise be followed by a second question while the first is still out.
    function askAgainInAMoment(): void {
      waiting = setTimeout(async () => {
        const answer = await getSourcesInNotebookFromBrowser(notebookId)

        // The list moved on while this question was out - the reader left the pane, or a later
        // render answered it better. Either way this answer is about a list nobody is looking at.
        if (stopped) return

        // Booked here rather than left to the list changing: an answer that happens to carry
        // the list the reader already has would otherwise be the last one ever asked for. A
        // list that did change starts a new watch, and this question is dropped along with it.
        if (answer.answered) setSources(answer.sources)

        if (answer.answered || answer.worthAskingAgain) askAgainInAMoment()
      }, BETWEEN_AN_ANSWER_AND_THE_NEXT_QUESTION_MS)
    }

    askAgainInAMoment()

    return () => {
      stopped = true
      clearTimeout(waiting)
    }
  }, [notebookId, sources])

  return {
    sources,
    forgetDeletedSource: (sourceId) =>
      setSources((shown) => shown.filter(({ id }) => id !== sourceId)),
  }
}
