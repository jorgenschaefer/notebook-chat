'use client'

import { Fragment, useId, useRef, useState, type FormEvent } from 'react'
import { A_SOURCE_IS_NEEDED_FIRST, readAskedQuestion } from '@/lib/chat/askedQuestion'
import { placeCitationMarkersInAnswer, type NumberedCitation } from '@/lib/chat/citationMarkers'
import type { ConversationTurn } from '@/lib/notebooks/notebookStore'
import { ConfirmDialog } from '../confirmDialog'
import { askQuestionFromBrowser } from './askQuestionFromBrowser'
import { CitationPanel } from './citationPanel'
import { clearConversationFromBrowser } from './clearConversationFromBrowser'

/**
 * A notebook's conversation and the composer beneath it.
 *
 * The exchange is written down whole or not at all, so a question is shown as waiting rather
 * than as said until the answer that comes with it has arrived: what is on the screen while the
 * model is working is this reader's question and a note that the answer is still coming, and
 * what replaces it is the pair as the server stored them. A question that was not answered
 * leaves the conversation as it was and stays in the box, where asking again is one press.
 *
 * What the server rendered is the conversation this starts from and nothing more: an exchange
 * added here is added here, and no later render replaces it. Nothing else writes to a notebook's
 * conversation, so there is nothing for a fresh render to carry that this pane does not already
 * have - and a render answered from before the last exchange landed would take it off the screen.
 */
export function Conversation({
  notebookId,
  conversation,
  questionable,
}: {
  notebookId: string
  conversation: ConversationTurn[]
  questionable: boolean
}) {
  const [turns, setTurns] = useState(conversation)
  const [question, setQuestion] = useState('')
  const [waitingOn, setWaitingOn] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [openedCitation, setOpenedCitation] = useState<NumberedCitation | null>(null)
  const [clearingIsBeingConfirmed, setClearingIsBeingConfirmed] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [clearingRefusal, setClearingRefusal] = useState<string | null>(null)
  // Which clearing the dialog on the screen is waiting on. Nothing calls back a request that is
  // already out, so one the reader has left behind is told apart from the current one by this
  // rather than acted on when it lands.
  const clearingsBegun = useRef(0)

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    // A notebook with nothing indexed in it has nothing to answer from, a question already out
    // is one to wait for rather than to send again, and a clearing on its way is one this
    // exchange would be written down behind - into a conversation about to be emptied.
    if (!questionable || waitingOn || clearing) {
      return
    }

    // The same rule the route applies, applied here first: a question it would refuse is one the
    // reader can be told about without a round trip. The route still applies it, because a
    // browser is not the only thing that can post to it.
    const asked = readAskedQuestion({ question })

    if (!asked.accepted) {
      setRefusal(asked.message)
      return
    }

    setRefusal(null)
    setWaitingOn(asked.question)

    const answer = await askQuestionFromBrowser(notebookId, asked.question)

    setWaitingOn(null)

    if (!answer.answered) {
      // Left as it was typed: a refusal a reader can act on is one they can act on without
      // writing the question out again.
      setRefusal(answer.message)
      return
    }

    setTurns((said) => [...said, ...answer.turns])
    setQuestion('')
  }

  async function clear() {
    const thisClearing = (clearingsBegun.current += 1)

    setClearing(true)
    setClearingRefusal(null)

    const cleared = await clearConversationFromBrowser(notebookId)

    // The conversation is gone whoever stayed to watch it go, so it leaves the screen either
    // way: what is shown is what the notebook holds, and it holds nothing now.
    if (cleared.cleared) {
      setTurns([])
      // The composer's complaint about a question that never went is about the exchange this
      // has just emptied, as far as anyone reading the pane can tell.
      setRefusal(null)
    }

    // A clearing the reader left behind: whatever it has to say about itself belongs to a dialog
    // that is no longer the one in front of them.
    if (thisClearing !== clearingsBegun.current) {
      return
    }

    setClearing(false)

    // The dialog is left open on what went wrong, so the reader reads it where they pressed and
    // can press again without finding their way back through the menu.
    if (!cleared.cleared) {
      setClearingRefusal(cleared.message)
      return
    }

    stopConfirmingTheClearing()
  }

  /**
   * The dialog is gone, however it went - the way out, Escape, or the clearing it asked for
   * having happened. Whatever is still out is left behind here, so that it neither writes its
   * refusal into the next dialog nor greets it already working, and nothing of this one is left
   * for the next to open on.
   */
  function stopConfirmingTheClearing(): void {
    clearingsBegun.current += 1
    setClearing(false)
    setClearingRefusal(null)
    setClearingIsBeingConfirmed(false)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* The header is the conversation's own rather than the pane's around it, because what
          hangs off it acts on the turns this component holds. */}
      <div className="flex items-center justify-between gap-3">
        <h2 id="conversation" className="text-sm font-semibold tracking-tight">
          Conversation
        </h2>
        <ConversationActions
          onClear={() => setClearingIsBeingConfirmed(true)}
          // An exchange is written down when its answer arrives, so one still on its way is
          // written after a clearing that overtakes it - and lands in the conversation the
          // reader was just told had been emptied.
          clearable={waitingOn === null}
        />
      </div>
      {/* Whatever is in it is spoken as it changes rather than only shown: an answer arriving is
          a change nobody pressed anything for at the moment it happens. The region wraps the
          empty state too, so that it is already in place when the first answer arrives - one
          introduced along with what it holds announces nothing. */}
      <div aria-live="polite" className="min-h-0 flex-1 overflow-y-auto">
        {turns.length === 0 && !waitingOn ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
            Ask a question and this notebook will answer it from its sources.
          </p>
        ) : (
          <ul aria-label="Conversation" className="flex flex-col gap-3">
            {turns.map((turn) => (
              <TurnOnScreen key={turn.id} turn={turn} onOpenCitation={setOpenedCitation} />
            ))}
            {waitingOn && (
              <>
                <TurnOnScreen
                  turn={{ id: 'waiting', author: 'USER', body: waitingOn, citations: [] }}
                  onOpenCitation={setOpenedCitation}
                />
                <li className="text-muted-foreground self-start text-sm">
                  Waiting for an answer…
                </li>
              </>
            )}
          </ul>
        )}
      </div>
      <form aria-label="Ask a question" method="post" onSubmit={ask} className="flex flex-col gap-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          <span className="sr-only">Question</span>
          <textarea
            rows={3}
            value={question}
            disabled={!questionable || waitingOn !== null || clearing}
            onChange={(typing) => setQuestion(typing.target.value)}
            placeholder="Ask a question about these sources."
            className="rounded-lg border px-3 py-2 font-normal disabled:opacity-60"
          />
        </label>
        {!questionable && <p className="text-muted-foreground text-sm">{A_SOURCE_IS_NEEDED_FIRST}</p>}
        {refusal && (
          <p role="alert" className="text-destructive text-sm">
            {refusal}
          </p>
        )}
        <button
          type="submit"
          disabled={!questionable || waitingOn !== null || clearing}
          className="bg-primary text-primary-foreground self-end rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-60"
        >
          Ask
        </button>
      </form>
      <CitationPanel opened={openedCitation} onClose={() => setOpenedCitation(null)} />
      <ConfirmDialog
        open={clearingIsBeingConfirmed}
        title="Clear this conversation?"
        whatWillBeRemoved="Every question and answer in this notebook will be removed, along with the citations on them. The notebook’s sources are kept, and you can ask about them again."
        confirmLabel="Clear conversation"
        confirming={clearing}
        refusal={clearingRefusal}
        onConfirm={clear}
        onClose={stopConfirmingTheClearing}
      />
    </div>
  )
}

/**
 * What can be done to the conversation as a whole, which is the one thing there is: clearing it.
 *
 * An overflow menu rather than a button on the header, because clearing is destructive and a
 * destructive action sitting in the open beside a composer is one that gets pressed by accident.
 *
 * A button that reveals another button, rather than the `menu` role and its item: that role
 * promises arrow-key navigation and a focus the reader is moved into, and promising it without
 * building it leaves a screen reader announcing a menu that does not behave like one. Ordinary
 * buttons behave the way Tab and Enter already work.
 */
function ConversationActions({
  onClear,
  clearable,
}: {
  onClear: () => void
  clearable: boolean
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const revealed = useId()

  return (
    <div
      className="relative"
      // Closed by leaving it, whether by Escape or by moving on to anything outside it, so a menu
      // nobody is using is not left hanging over the conversation.
      onKeyDown={(pressed) => {
        if (pressed.key === 'Escape') setOpen(false)
      }}
      onBlur={(left) => {
        if (!left.currentTarget.contains(left.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label="Conversation actions"
        aria-expanded={open}
        aria-controls={open ? revealed : undefined}
        onClick={() => setOpen((shown) => !shown)}
        className="text-muted-foreground rounded-lg border px-2 py-1 text-xs font-medium"
      >
        ⋯
      </button>
      {open && (
        <div
          id={revealed}
          className="bg-background absolute right-0 z-10 mt-1 min-w-max rounded-lg border p-1 shadow-md"
        >
          <button
            type="button"
            disabled={!clearable}
            // Focus is put back on the button that opened the menu before the item goes with it,
            // so that the dialog opening next records the button as what it was opened from and
            // hands focus back there when it closes. An item that unmounts first leaves the
            // reader at the top of the document.
            onClick={() => {
              trigger.current?.focus()
              setOpen(false)
              onClear()
            }}
            className="text-destructive w-full rounded-md px-3 py-2 text-left text-sm font-medium disabled:opacity-60"
          >
            Clear conversation
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * The reader's own turns pushed to the end of the column, and the answers to the start.
 *
 * An answer carries its markers where the stretches they ground end, and the citations behind
 * them underneath it. Nothing about either is read out of what the model wrote: the places come
 * from the offsets stored with the citations, so a bracketed number in the prose is prose, and a
 * marker stands where it stood when the answer was written however often the page is reloaded.
 */
function TurnOnScreen({
  turn,
  onOpenCitation,
}: {
  turn: ConversationTurn
  onOpenCitation: (citation: NumberedCitation) => void
}) {
  const marked = placeCitationMarkersInAnswer(turn.body, turn.citations)
  const cited = marked.flatMap(({ markers }) => markers)

  return (
    <li
      className={
        turn.author === 'USER'
          ? 'bg-muted max-w-[80%] self-end rounded-lg px-3 py-2 text-sm whitespace-pre-wrap'
          : 'flex max-w-[80%] flex-col gap-2 self-start rounded-lg border px-3 py-2 text-sm'
      }
    >
      <span className="whitespace-pre-wrap">
        {marked.map(({ text, markers }, stretch) => (
          <Fragment key={stretch}>
            {text}
            {markers.map((marker) => (
              <button
                key={marker.citation.id}
                type="button"
                aria-label={`Citation ${marker.number}`}
                onClick={() => onOpenCitation(marker)}
                className="text-primary align-super text-[0.65rem] font-semibold"
              >
                {marker.number}
              </button>
            ))}
          </Fragment>
        ))}
      </span>
      {cited.length > 0 && (
        <ul aria-label="Citations" className="flex flex-col items-start gap-1 border-t pt-2">
          {cited.map((marker) => (
            <li key={marker.citation.id}>
              <button
                type="button"
                onClick={() => onOpenCitation(marker)}
                className="text-muted-foreground text-left text-xs underline-offset-2 hover:underline"
              >
                {`Citation ${marker.number}: ${whatItRestsOn(marker)}`}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/** The source a citation names, with the page for one that has pages - or that it is gone. */
function whatItRestsOn({ citation: { source, pageNumber } }: NumberedCitation): string {
  if (!source) {
    return 'source removed'
  }

  return pageNumber === null ? source.title : `${source.title}, page ${pageNumber}`
}
