/**
 * @file The envelope this application's own answers travel in, read from the browser. One place
 * knows its shape, because a change to it makes every reading of it wrong at once.
 */

/** The fields an answer came back with, before any one of them has been looked at. */
type AnswerBody = Record<string, unknown>

/**
 * What came back in an answer, as fields to read.
 *
 * Nothing that arrives is trusted to be JSON, or to be this application's JSON: a gateway that
 * answered instead of the route, a captive portal, an accepted call with no body at all, a body
 * that is a list or a bare word - all come back as nothing to read rather than as an exception
 * the caller has to catch or a value that is not what its type says it is.
 */
export async function readAnswerBody(response: Response): Promise<AnswerBody> {
  const answered: unknown = await response.json().catch(() => null)
  const hasFields = typeof answered === 'object' && answered !== null && !Array.isArray(answered)

  return hasFields ? (answered as AnswerBody) : {}
}

/**
 * The words a refusal carries for the reader, or the caller's own when it carries none.
 *
 * A refusal this application composed carries words meant for a reader; anything else - a gateway
 * that answered instead, a body that is not ours, an acceptance with nothing in it the caller
 * asked for - carries none, and telling the reader to try again beats showing them the wreckage.
 *
 * @param couldNotBeDone what to tell the reader instead, worded by the caller so that it is
 * independent of anything the server composes.
 */
export function refusalMessage(answered: AnswerBody, couldNotBeDone: string): string {
  return typeof answered.message === 'string' ? answered.message : couldNotBeDone
}
