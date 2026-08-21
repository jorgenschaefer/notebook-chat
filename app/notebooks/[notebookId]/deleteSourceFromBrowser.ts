/**
 * How long the deletion is waited on before it is given up on. A connection that hangs rather
 * than fails would otherwise leave the reader watching a dialog that never settles.
 */
const BEFORE_DELETING_IS_GIVEN_UP_ON_MS = 10_000

export type DeletedSource = { deleted: true } | { deleted: false; message: string }

/**
 * What a reader is told when the refusal carried no reason of its own, or never arrived. Worded
 * apart from anything the server composes, so that the two are independent.
 */
const THE_SOURCE_COULD_NOT_BE_DELETED = 'The source could not be deleted. Try again in a moment.'

/**
 * Deletes one source, and reports what came back.
 *
 * Nothing is taken off the screen until the server says it is gone: a deletion that stopped part
 * way leaves the source both in the notebook and on the list, which is what lets the reader ask
 * for it again.
 */
export async function deleteSourceFromBrowser(sourceId: string): Promise<DeletedSource> {
  const response = await fetch(`/api/sources/${encodeURIComponent(sourceId)}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(BEFORE_DELETING_IS_GIVEN_UP_ON_MS),
  }).catch(() => null)

  if (!response) {
    return { deleted: false, message: THE_SOURCE_COULD_NOT_BE_DELETED }
  }

  // The one answer this application gives when the source is gone, rather than any agreeable
  // status: a gateway or a captive portal answering `200` in its place would otherwise take the
  // source off the screen while the notebook still holds every byte of it.
  //
  // A source that is not there is the state that was asked for, so it counts as gone too. A
  // reader who confirmed twice, or who deleted it in another tab, is told it worked - which is
  // true - rather than shown a failure that would have them try it a third time. The route
  // answers the same way for a source that was never theirs, and one of those never reaches this
  // list to be deleted from it.
  if (response.status === 204 || response.status === 404) {
    return { deleted: true }
  }

  // A refusal this application composed carries words meant for a reader; anything else - a
  // gateway that answered instead, a body that is not ours - carries none, and telling the
  // reader to try again beats showing them the wreckage.
  const refused = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>

  return {
    deleted: false,
    message:
      typeof refused.message === 'string' ? refused.message : THE_SOURCE_COULD_NOT_BE_DELETED,
  }
}
