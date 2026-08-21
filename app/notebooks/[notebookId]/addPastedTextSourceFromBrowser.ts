import type { PastedTextSource } from '@/lib/sources/pastedTextSource'

export type AddPastedTextSourceOutcome =
  | { added: true; sourceId: string }
  | { added: false; message: string }

const couldNotAdd = 'The source could not be added. Try again in a moment.'

/**
 * Asks for a block of pasted text to be added to a notebook as a source, and reports what came
 * back. Answered as soon as the source exists rather than once it is indexed: the indexing runs
 * off the request, and the notebook shows how far it has got.
 */
export async function addPastedTextSourceFromBrowser(
  notebookId: string,
  pasted: PastedTextSource,
): Promise<AddPastedTextSourceOutcome> {
  const response = await fetch(
    `/api/notebooks/${encodeURIComponent(notebookId)}/sources`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(pasted),
    },
  ).catch(() => null)

  if (!response) {
    // The request never arrived - an offline browser, a dropped connection - which is a refusal
    // the reader has to be told about, not an exception to leave the dialog waiting on.
    return { added: false, message: couldNotAdd }
  }

  const answered: unknown = await response.json().catch(() => null)
  const { sourceId, message } = (answered ?? {}) as Record<string, unknown>

  if (response.ok && typeof sourceId === 'string') {
    return { added: true, sourceId }
  }

  // A refusal the application composed carries a message meant for a reader. Anything else - a
  // gateway that answered instead, or an acceptance with no source in it - carries none, and
  // telling the reader to try again beats showing them the wreckage.
  return { added: false, message: typeof message === 'string' ? message : couldNotAdd }
}
