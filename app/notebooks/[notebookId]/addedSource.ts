/**
 * @file What a browser makes of an answer to a call that adds a source. Every such call ends the
 * same way - a source that was added, or words a reader can act on - so the reading of it is
 * here once rather than once per kind of source.
 */

import { readAnswerBody, refusalMessage } from '@/lib/http/answerBody'

export type AddedSource = { added: true; sourceId: string } | { added: false; message: string }

/** What a reader is told when the answer carried no reason of its own, or never arrived. */
const COULD_NOT_ADD_A_SOURCE = 'The source could not be added. Try again in a moment.'

/**
 * The source a call added, or why it did not.
 *
 * The id comes back in the answer for the calls that create a source, and is already in hand for
 * the call that only says a stored file has landed - hence `known`. A call that never arrived is
 * a refusal like any other, and is told to the reader in the same words.
 */
export async function readAddedSource(
  response: Response | null,
  known?: string,
): Promise<AddedSource> {
  if (!response) {
    return { added: false, message: COULD_NOT_ADD_A_SOURCE }
  }

  // An accepted call may answer with no body at all, which is not a failure to read: what such a
  // call adds is the source the caller already named.
  const answered = await readAnswerBody(response)
  const sourceId = known ?? answered.sourceId

  if (response.ok && typeof sourceId === 'string') {
    return { added: true, sourceId }
  }

  return { added: false, message: refusalMessage(answered, COULD_NOT_ADD_A_SOURCE) }
}
