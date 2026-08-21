'use client'

import { useState, type FormEvent } from 'react'
import { A_SOURCE_IS_NEEDED_FIRST, readAskedQuestion } from '@/lib/chat/askedQuestion'
import type { ConversationTurn } from '@/lib/notebooks/notebookStore'
import { askQuestionFromBrowser } from './askQuestionFromBrowser'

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

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    // A notebook with nothing indexed in it has nothing to answer from, and a question already
    // out is one to wait for rather than to send again.
    if (!questionable || waitingOn) {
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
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
          <ul className="flex flex-col gap-3">
            {turns.map((turn) => (
              <SaidTurn key={turn.id} turn={turn} />
            ))}
            {waitingOn && (
              <>
                <SaidTurn turn={{ id: 'waiting', author: 'USER', body: waitingOn }} />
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
            disabled={!questionable || waitingOn !== null}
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
          disabled={!questionable || waitingOn !== null}
          className="bg-primary text-primary-foreground self-end rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-60"
        >
          Ask
        </button>
      </form>
    </div>
  )
}

/** The reader's own turns pushed to the end of the column, and the answers to the start. */
function SaidTurn({ turn }: { turn: ConversationTurn }) {
  return (
    <li
      className={
        turn.author === 'USER'
          ? 'bg-muted max-w-[80%] self-end rounded-lg px-3 py-2 text-sm whitespace-pre-wrap'
          : 'max-w-[80%] self-start rounded-lg border px-3 py-2 text-sm whitespace-pre-wrap'
      }
    >
      {turn.body}
    </li>
  )
}
