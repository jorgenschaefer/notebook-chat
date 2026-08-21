import { readAnswerBody, refusalMessage } from '@/lib/http/answerBody'

export type CreateNotebookFromBrowserOutcome =
  | { created: true; notebookId: string }
  | { created: false; message: string }

const couldNotCreate = 'The notebook could not be created. Try again in a moment.'

/**
 * Asks for a notebook under the given title and reports what came back. The id is what the
 * caller needs and all it gets: the notebook it names is then rendered by the server for
 * whoever the session cookie names, which is the only reader that may see the rest of it.
 */
export async function createNotebookFromBrowser(
  title: string,
): Promise<CreateNotebookFromBrowserOutcome> {
  const response = await fetch('/api/notebooks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title }),
  }).catch(() => null)

  if (!response) {
    // The request never arrived - an offline browser, a dropped connection - which is a refusal
    // the reader has to be told about, not an exception to leave the form waiting on.
    return { created: false, message: couldNotCreate }
  }

  const answered = await readAnswerBody(response)

  if (response.ok && typeof answered.notebookId === 'string') {
    return { created: true, notebookId: answered.notebookId }
  }

  return { created: false, message: refusalMessage(answered, couldNotCreate) }
}
