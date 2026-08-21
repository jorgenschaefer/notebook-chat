import { deleteStoredPdf } from '@/lib/blob/uploadedPdfStore'
import { deleteFileSearchStore } from '@/lib/gemini/fileSearchStore'
import {
  deleteNotebookOwnedBy,
  getNotebookToDeleteOwnedBy,
  type NotebookToDelete,
} from './notebookStore'

export type NotebookDeletion =
  | { outcome: 'deleted' }
  | { outcome: 'noSuchNotebook' }
  | { outcome: 'notDeleted'; message: string }

/**
 * Why a deletion stopped where it did, in words its owner can act on.
 *
 * Neither says nothing was removed, because by the time a step fails something of the notebook
 * may already be gone: what is true either way is that the notebook is still here, and that
 * asking again is what finishes it.
 */
const COULD_NOT_BE_REMOVED = {
  fromStorage:
    'A file uploaded to this notebook could not be removed from storage. The notebook is still here; try again in a moment.',
  fromTheSearchIndex:
    'This notebook could not be removed from the search index. The notebook is still here; try again in a moment.',
} as const

/**
 * Deletes one whole notebook: the files stored for its sources, the search index it owns, and
 * then its own row - and with that row its sources, its conversation, and the citations on it.
 *
 * Outside in, and a step that fails stops the whole thing. The row is the only handle this
 * application has on either of the other two, so a row deleted first and a removal that then
 * failed would leave an index nobody can find still holding every word of the notebook, and
 * files nobody can reach still stored - which is why the cheap write is the one that goes last.
 *
 * A notebook that is not this owner's is answered as one that is not there.
 */
export async function deleteNotebook(
  ownerId: string,
  notebookId: string,
): Promise<NotebookDeletion> {
  const notebook = await getNotebookToDeleteOwnedBy(ownerId, notebookId)

  if (!notebook) {
    return { outcome: 'noSuchNotebook' }
  }

  const stopped = await removeWhatIsKeptOutside(notebook)

  if (stopped) {
    return { outcome: 'notDeleted', message: stopped }
  }

  await deleteNotebookOwnedBy(ownerId, notebookId)

  return { outcome: 'deleted' }
}

/**
 * Takes away everything of one notebook that is kept outside this database, and answers with
 * what stopped it - or with nothing at all when there is nothing of it left out there.
 *
 * The files go before the index, which is the one place this differs from deleting a single
 * source. Removing a document from an index can be asked for again as often as it takes;
 * removing the index itself cannot, so an index taken away before a file that then refused to go
 * would leave the notebook naming an index that is no longer there - and every later attempt
 * failing on that first step, with nothing that could ever finish the deletion.
 *
 * The files are found by walking the notebook's own sources, because those rows are the record
 * of what was ever stored. A notebook that has needed no index yet has none to remove, and a
 * source that never had a file has none to look for.
 */
async function removeWhatIsKeptOutside(notebook: NotebookToDelete): Promise<string | null> {
  for (const source of notebook.sources) {
    if (!source.blobPathname) continue

    try {
      await deleteStoredPdf(source.blobPathname)
    } catch (failure) {
      // What the owner is shown says which step; what an operator needs is the cause underneath
      // it, which nothing else on this path records.
      console.error(
        `the stored file of the source ${source.id} in the notebook ${notebook.id} was kept`,
        failure,
      )

      return COULD_NOT_BE_REMOVED.fromStorage
    }
  }

  if (notebook.fileSearchStoreName) {
    try {
      await deleteFileSearchStore(notebook.fileSearchStoreName)
    } catch (failure) {
      console.error(`the search index of the notebook ${notebook.id} was kept`, failure)

      return COULD_NOT_BE_REMOVED.fromTheSearchIndex
    }
  }

  return null
}
