import { askTheServerToRemove } from './askTheServerToRemove'

export type DeletedNotebook = { deleted: true } | { deleted: false; message: string }

/**
 * What a reader is told when the refusal carried no reason of its own, or never arrived. Worded
 * apart from anything the server composes, so that the two are independent.
 */
const THE_NOTEBOOK_COULD_NOT_BE_DELETED = 'The notebook could not be deleted. Try again in a moment.'

/**
 * Deletes one whole notebook, and reports what came back.
 *
 * Nothing is taken off the screen until the server says it is gone: a deletion that stopped part
 * way leaves the notebook and everything in it exactly as it was, which is what lets the reader
 * ask for it again.
 */
export async function deleteNotebookFromBrowser(notebookId: string): Promise<DeletedNotebook> {
  const removal = await askTheServerToRemove(
    `/api/notebooks/${encodeURIComponent(notebookId)}`,
    THE_NOTEBOOK_COULD_NOT_BE_DELETED,
  )

  return removal.removed ? { deleted: true } : { deleted: false, message: removal.message }
}
