import type { PastedTextSource } from '@/lib/sources/pastedTextSource'
import { readAddedSource, type AddedSource } from './addedSource'

/**
 * Asks for a block of pasted text to be added to a notebook as a source, and reports what came
 * back. Answered as soon as the source exists rather than once it is indexed: the indexing runs
 * off the request, and the notebook shows how far it has got.
 */
export async function addPastedTextSourceFromBrowser(
  notebookId: string,
  pasted: PastedTextSource,
): Promise<AddedSource> {
  const response = await fetch(`/api/notebooks/${encodeURIComponent(notebookId)}/sources`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(pasted),
  }).catch(() => null)

  return readAddedSource(response)
}
