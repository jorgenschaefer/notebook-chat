import type { ListedSource } from '@/lib/notebooks/notebookStore'

export type SourcesInNotebookAnswer =
  | { answered: true; sources: ListedSource[] }
  /**
   * Nothing usable came back. A stumble - an offline browser, a gateway, an application that
   * came apart - is worth asking past; a refusal is not, because what it refuses is the reader
   * or the notebook, and neither of those changes while a tab sits open.
   */
  | { answered: false; worthAskingAgain: boolean }

/**
 * How long a question is given before it is abandoned. A connection that hangs rather than
 * fails would otherwise be waited on for as long as the tab is open, and a watcher that asks
 * again only once it has been answered would never ask again at all.
 */
const BEFORE_A_QUESTION_IS_GIVEN_UP_ON_MS = 10_000

/**
 * Asks how far a notebook's sources have got, and reports what came back.
 *
 * The list is answered even when it is empty, which is a different thing from no answer at all:
 * the reader is watching a list they can already see, so an answer that never arrived leaves it
 * as it is, while an empty list means the notebook holds nothing and the pane says so.
 */
export async function getSourcesInNotebookFromBrowser(
  notebookId: string,
): Promise<SourcesInNotebookAnswer> {
  const response = await fetch(`/api/notebooks/${encodeURIComponent(notebookId)}/sources`, {
    signal: AbortSignal.timeout(BEFORE_A_QUESTION_IS_GIVEN_UP_ON_MS),
  }).catch(() => null)

  if (!response) {
    return { answered: false, worthAskingAgain: true }
  }

  if (!response.ok) {
    // The two refusals this question has an answer for: the reader is no longer signed in, or
    // the notebook is not theirs to watch. Neither changes while a tab sits open. Anything else
    // - a moment's trouble, a limit to wait out - the next question may well get past.
    const refused = response.status === 401 || response.status === 404

    return { answered: false, worthAskingAgain: !refused }
  }

  const answered: unknown = await response.json().catch(() => null)
  const { sources } = (answered ?? {}) as Record<string, unknown>

  // The list is our own route's to compose, so what arrives is checked for being a list and
  // trusted for the rest: a body shaped like anything else came from something that is not this
  // application, and there is nothing in it to show a reader.
  return Array.isArray(sources)
    ? { answered: true, sources: sources as ListedSource[] }
    : { answered: false, worthAskingAgain: true }
}
