import type { ConversationTurn } from '@/lib/notebooks/notebookStore'

/**
 * How long an answer is waited for before the question is given up on.
 *
 * Five seconds inside the time the route is allowed to run, so a generation that runs long ends
 * as a refusal this composer wrote rather than as whatever a platform makes of a function it cut
 * off - and the reader is told to ask again instead of being shown half an answer.
 */
export const BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS = 55_000

export type AskedQuestionAnswer =
  | { answered: true; turns: ConversationTurn[] }
  | { answered: false; message: string }

/**
 * What a reader is told when the answer carried no reason of its own, or never arrived. Worded
 * apart from anything the server composes, so that the two are independent: a refusal this
 * application wrote reaches the reader in its own words, and this is what is left when there
 * were none.
 */
const THE_QUESTION_COULD_NOT_BE_ANSWERED = 'The question could not be answered. Ask again in a moment.'

/**
 * Asks a question of one notebook and reports what came back: both turns of the exchange as they
 * were written down, or words the reader can act on.
 *
 * Nothing is shown as written until the server says it was, because nothing is: the exchange is
 * stored whole, after the answer arrives, or not at all.
 */
export async function askQuestionFromBrowser(
  notebookId: string,
  question: string,
): Promise<AskedQuestionAnswer> {
  const response = await fetch(`/api/notebooks/${encodeURIComponent(notebookId)}/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question }),
    signal: AbortSignal.timeout(BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS),
  }).catch(() => null)

  if (!response) {
    return { answered: false, message: THE_QUESTION_COULD_NOT_BE_ANSWERED }
  }

  const answered = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>

  // The turns are our own route's to compose, so what arrives is checked for being a list and
  // trusted for the rest: a body shaped like anything else came from something that is not this
  // application, and there is nothing in it to show a reader.
  if (response.ok && Array.isArray(answered.turns)) {
    return { answered: true, turns: answered.turns as ConversationTurn[] }
  }

  // A refusal this application composed carries words meant for a reader; anything else - a
  // gateway that answered instead, an answer with no turns in it - carries none, and telling
  // the reader to ask again beats showing them the wreckage.
  return {
    answered: false,
    message: typeof answered.message === 'string' ? answered.message : THE_QUESTION_COULD_NOT_BE_ANSWERED,
  }
}
