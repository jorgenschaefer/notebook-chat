'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { NumberedCitation } from '@/lib/chat/citationMarkers'
import { locateCitedPassageInSourceText, type CitedPassage } from '@/lib/chat/citedPassage'
import type { Citation, StoredSourceText } from '@/lib/notebooks/notebookStore'
import { getSourceTextFromBrowser } from './getSourceTextFromBrowser'

/**
 * What one citation rests on, opened over the conversation as a sheet from the right.
 *
 * A pasted source is shown around its passage, so the reader sees the sentence where it sits. A
 * PDF is shown as the passage and the page it begins on and nothing else: the file itself is
 * never served back to a browser, so there is no document here to render and the page is a
 * locator to find it by rather than a claim about where the sentence sits. A source that has
 * been deleted leaves the passage, which was copied down when the answer was written and is
 * still what the answer rested on, and no way through to a source that is not there.
 */
export function CitationPanel({
  opened,
  onClose,
}: {
  opened: NumberedCitation | null
  onClose: () => void
}) {
  const frame = useRef<HTMLDialogElement>(null)
  const named = useId()

  // Opened as a modal rather than shown: it is the browser that then traps focus inside it, dims
  // what is behind, and closes it on Escape, none of which is worth hand-rolling.
  useEffect(() => {
    if (opened) {
      frame.current?.showModal()
    } else {
      frame.current?.close()
    }
  }, [opened])

  return (
    // Kept on the page whether it is open or not, so that closing it is the browser closing a
    // dialog rather than React taking the node away: closing is what hands focus back to the
    // marker that opened it, and a node that has gone never closes.
    <dialog
      ref={frame}
      onClose={onClose}
      aria-labelledby={named}
      className="bg-background text-foreground mt-0 mr-0 mb-0 ml-auto h-full max-h-none w-full max-w-md rounded-none border-l p-0 backdrop:bg-black/50"
    >
      {opened && (
        <div className="flex h-full flex-col gap-4 p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 id={named} className="text-base font-semibold tracking-tight">
              Citation {opened.number}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="text-muted-foreground rounded-lg border px-2 py-1 text-xs font-medium"
            >
              Close
            </button>
          </div>
          <WhereItCameFrom citation={opened.citation} />
          <CitedText citation={opened.citation} />
        </div>
      )}
    </dialog>
  )
}

/** The source, named as its owner named it - or said to be gone, with nowhere to go instead. */
function WhereItCameFrom({ citation: { source, pageNumber } }: { citation: Citation }) {
  if (!source) {
    return (
      <p className="text-muted-foreground text-sm">
        This source has been removed from the notebook. The passage below is the copy kept with
        the answer.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium">{source.title}</p>
      {pageNumber !== null && (
        // Where the passage begins, said so, because that is what the number is: a locator, not
        // a claim about the page the sentence it supports sits on.
        <p className="text-muted-foreground text-xs">
          Page {pageNumber} — where this passage begins
        </p>
      )}
    </div>
  )
}

/**
 * The passage, inside the text its source stored where that can be found and on its own where it
 * cannot.
 *
 * Only a pasted source has any text to look in, and only one still in the notebook can be asked
 * for it. Everything else shows the passage alone, which is what verifies the claim and is
 * already in hand.
 */
function CitedText({ citation: { source, citedText } }: { citation: Citation }) {
  const inItsPlace = useCitedPassageInItsSource(source, citedText)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
      {inItsPlace ? (
        <>
          {inItsPlace.before}
          <mark className="bg-primary/20 text-foreground rounded-sm">{inItsPlace.passage}</mark>
          {inItsPlace.after}
        </>
      ) : (
        <mark className="bg-primary/20 text-foreground rounded-sm">{citedText}</mark>
      )}
    </div>
  )
}

/**
 * Where the passage sits in the text its source stored, once that text has been fetched and the
 * passage found in it - and nothing, which is the ordinary outcome, when either did not happen.
 */
function useCitedPassageInItsSource(
  source: Citation['source'],
  citedText: string,
): CitedPassage | null {
  const [stored, setStored] = useState<StoredSourceText | null>(null)
  // A PDF keeps its bytes in a private store and no text of its own, and a source that has been
  // deleted has neither: in both cases there is nothing to ask for. Read out here so that what
  // the fetch below turns on is which source it is, rather than which object it arrived in.
  const sourceIdToRead = source?.kind === 'TEXT' ? source.id : null

  useEffect(() => {
    if (!sourceIdToRead) {
      return
    }

    let wanted = true

    getSourceTextFromBrowser(sourceIdToRead).then((text) => {
      if (wanted) setStored(text)
    })

    // The reader closed the panel or opened another citation while this was on its way, and what
    // arrives belongs to a source they are no longer looking at.
    return () => {
      wanted = false
    }
  }, [sourceIdToRead])

  // Held text is used only where it is this citation's own source's. What is held after opening
  // one citation and then another is the text the first one asked for, and reading a passage
  // against it would put one source's words on the screen as the surroundings of another's.
  //
  // Walked once for a given body and passage rather than on every render: a pasted source runs
  // to a couple of hundred thousand characters, and nothing about where the passage sits in it
  // changes while the reader looks at it.
  return useMemo(
    () =>
      stored && stored.id === source?.id
        ? locateCitedPassageInSourceText(stored.textBody, citedText)
        : null,
    [stored, source?.id, citedText],
  )
}
