import type { AnswerGrounding } from '@/lib/gemini/answerGroundings'
import { generateGroundedAnswer, type GroundedAnswer } from '@/lib/gemini/groundedAnswer'
import {
  getNotebookToQuestionOwnedBy,
  recordAnsweredQuestionInNotebookOwnedBy,
  type CitationToRecord,
  type ConversationTurn,
  type SaidTurn,
} from '@/lib/notebooks/notebookStore'
import {
  countAttemptAgainstRateLimit,
  forgiveCountedAttempt,
  type RateLimit,
} from '@/lib/rateLimit/rateLimit'
import { composeGroundedQuestion } from './groundedQuestion'

/**
 * How many questions one user may ask in an hour, across all their notebooks. Every question is
 * a retrieval and a generation paid for on the far side of an API key, and the whole conversation
 * goes with each one, so the cost of a question grows as the conversation does.
 */
export const MESSAGES_PER_HOUR: RateLimit = {
  scope: 'chatMessage',
  attempts: 60,
  windowMs: 60 * 60 * 1000,
}

export type AnsweredQuestion =
  | { outcome: 'answered'; turns: ConversationTurn[] }
  | { outcome: 'noSuchNotebook' }
  | { outcome: 'noReadySource' }
  | { outcome: 'couldNotBeAnswered' }
  | { outcome: 'rateLimited'; resetsAt: Date; retryAfterSeconds: number }

/**
 * Answers one question from the sources of one notebook, and writes the exchange down.
 *
 * The whole answer is in hand before anything is written, so the question and the answer are
 * stored together or not at all: a call that fails leaves the conversation exactly as it was and
 * the asker with something they can send again. The conversation so far goes back with the
 * question, all of it, so a follow-up means what a reader meant by it.
 */
export async function answerQuestionAboutNotebook(
  ownerId: string,
  notebookId: string,
  question: string,
): Promise<AnsweredQuestion> {
  // Counted before it is judged, so that questions arriving together are each bound by the limit
  // rather than all reading the same total from before the burst.
  const attempt = await countAttemptAgainstRateLimit(MESSAGES_PER_HOUR, ownerId)

  if (!attempt.withinLimit) {
    return {
      outcome: 'rateLimited',
      resetsAt: attempt.resetsAt,
      retryAfterSeconds: attempt.retryAfterSeconds,
    }
  }

  const notebook = await getNotebookToQuestionOwnedBy(ownerId, notebookId)

  // Nothing was asked of the model, so nothing was spent. A mistyped id or a notebook with
  // nothing indexed in it would otherwise eat an hour's allowance for questions never put.
  if (!notebook) {
    await forgiveCountedAttempt(attempt)

    return { outcome: 'noSuchNotebook' }
  }

  if (!notebook.fileSearchStoreName || notebook.readySources === 0) {
    await forgiveCountedAttempt(attempt)

    return { outcome: 'noReadySource' }
  }

  // The store name comes from the notebook that was named in the request and read as its owner's,
  // which is what makes answering out of somebody else's index impossible rather than forbidden.
  const answer = await answerFrom(notebook.fileSearchStoreName, notebook.conversation, question)

  // Kept counted rather than given back, unlike the refusals above: those are answered before
  // anything leaves this application, while from here there is no telling a call that was made
  // and failed from one that never went out - and the first of those has been paid for.
  if (answer === null) {
    return { outcome: 'couldNotBeAnswered' }
  }

  const turns = await recordAnsweredQuestionInNotebookOwnedBy(ownerId, notebookId, {
    question,
    answer: answer.text,
    citations: answer.groundings.map(citationResolvedFrom),
  })

  // The notebook went while the answer was being written. There is nothing left to write the
  // exchange against, and the asker is told what they would have been told a moment earlier.
  if (!turns) {
    return { outcome: 'noSuchNotebook' }
  }

  return { outcome: 'answered', turns }
}

/**
 * The citation one grounding makes: the source it points at, the passage of it the model was
 * shown, and where in the answer that passage is being relied on.
 *
 * The source is the document's display name and nothing else. A grounding carries no resource
 * name and no id, only the display name the document was uploaded under - which is the id of the
 * source it was made from, chosen for exactly this because a filename is not unique within a
 * notebook and would resolve two sources to one. Whether that id is a source of the notebook
 * being answered is settled where the citation is written down, against the notebook itself.
 */
function citationResolvedFrom(grounding: AnswerGrounding): CitationToRecord {
  return {
    sourceId: grounding.documentDisplayName,
    pageNumber: grounding.pageNumber,
    citedText: grounding.citedText,
    startIndex: grounding.startIndex,
    endIndex: grounding.endIndex,
  }
}

/**
 * The answer, or nothing at all when the model did not produce one - a call that failed, a
 * connection that went, an answer that came back empty.
 *
 * Swallowed here rather than thrown, because there is one thing to do about any of them and it
 * is the same thing: nothing is written down, and the asker is told they can try again. What
 * actually went wrong is for an operator to read in the log.
 */
async function answerFrom(
  fileSearchStoreName: string,
  conversation: SaidTurn[],
  question: string,
): Promise<GroundedAnswer | null> {
  try {
    return await generateGroundedAnswer(
      composeGroundedQuestion(fileSearchStoreName, conversation, question),
    )
  } catch (failure) {
    console.error(`the question put to ${fileSearchStoreName} was not answered`, failure)

    return null
  }
}
