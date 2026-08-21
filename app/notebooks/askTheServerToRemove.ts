/**
 * How long a removal is waited on before it is given up on. A connection that hangs rather than
 * fails would otherwise leave the reader watching a dialog that never settles.
 */
const BEFORE_A_REMOVAL_IS_GIVEN_UP_ON_MS = 10_000

/** How a removal came back: done, or not done with words its reader can act on. */
export type Removal = { removed: true } | { removed: false; message: string }

/**
 * Asks the server to remove one thing, and reports what came back.
 *
 * The protocol a removal that may find nothing there speaks, in one place: what is being removed
 * decides the address and the wording, and nothing else about the asking differs. Whoever calls
 * this puts the answer back into the words of their own removal, because "deleted" is what the
 * screens around them say.
 *
 * Clearing a conversation asks in its own way rather than through this, and deliberately: a
 * notebook that is not there is not a conversation that was cleared, and its reader is told so
 * rather than shown an emptied pane where a notebook used to be.
 *
 * @param couldNotBeRemoved what to tell the reader when the refusal carried no reason of its
 * own, or never arrived - worded by the caller, so that it is independent of anything the server
 * composes.
 */
export async function askTheServerToRemove(
  path: string,
  couldNotBeRemoved: string,
): Promise<Removal> {
  const response = await fetch(path, {
    method: 'DELETE',
    signal: AbortSignal.timeout(BEFORE_A_REMOVAL_IS_GIVEN_UP_ON_MS),
  }).catch(() => null)

  if (!response) {
    return { removed: false, message: couldNotBeRemoved }
  }

  // The one answer this application gives when the thing is gone, rather than any agreeable
  // status: a gateway or a captive portal answering `200` in its place would otherwise take it
  // off the screen while the account still holds every byte of it.
  //
  // Something that is not there is the state that was asked for, so it counts as gone too. A
  // reader who confirmed twice, or who removed it in another tab, is told it worked - which is
  // true - rather than shown a failure that would have them try it a third time. The routes
  // answer the same way for a record that was never theirs, and one of those never reaches a
  // screen to be removed from it.
  if (response.status === 204 || response.status === 404) {
    return { removed: true }
  }

  // A refusal this application composed carries words meant for a reader; anything else - a
  // gateway that answered instead, a body that is not ours - carries none, and telling the
  // reader to try again beats showing them the wreckage.
  const refused = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>

  return {
    removed: false,
    message: typeof refused.message === 'string' ? refused.message : couldNotBeRemoved,
  }
}
