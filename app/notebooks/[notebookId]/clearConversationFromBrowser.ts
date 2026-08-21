import { readAnswerBody, refusalMessage } from '@/lib/http/answerBody'

/**
 * How long the clearing is waited on before it is given up on. A connection that hangs rather
 * than fails would otherwise leave the reader watching a dialog that never settles.
 */
const BEFORE_CLEARING_IS_GIVEN_UP_ON_MS = 10_000

export type ClearedConversation = { cleared: true } | { cleared: false; message: string }

/**
 * What a reader is told when the refusal carried no reason of its own, or never arrived. Worded
 * apart from anything the server composes, so that the two are independent.
 */
const THE_CONVERSATION_COULD_NOT_BE_CLEARED =
  'The conversation could not be cleared. Try again in a moment.'

/**
 * Clears one notebook's whole conversation, and reports what came back.
 *
 * Nothing is taken off the screen until the server says it is gone: what a reader sees is what
 * the notebook holds, and a clearing that failed leaves both as they were.
 */
export async function clearConversationFromBrowser(
  notebookId: string,
): Promise<ClearedConversation> {
  const response = await fetch(`/api/notebooks/${encodeURIComponent(notebookId)}/conversation`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(BEFORE_CLEARING_IS_GIVEN_UP_ON_MS),
  }).catch(() => null)

  if (!response) {
    return { cleared: false, message: THE_CONVERSATION_COULD_NOT_BE_CLEARED }
  }

  // The one answer this application gives when the conversation is gone, rather than any
  // agreeable status: a gateway or a captive portal answering `200` in its place would otherwise
  // take the conversation off the screen while the notebook still holds every word of it.
  if (response.status === 204) {
    return { cleared: true }
  }

  return {
    cleared: false,
    message: refusalMessage(await readAnswerBody(response), THE_CONVERSATION_COULD_NOT_BE_CLEARED),
  }
}
