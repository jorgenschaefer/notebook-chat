import { deleteStoredPdf } from '@/lib/blob/uploadedPdfStore'
import {
  deleteSourceOwnedBy,
  getSourceToDeleteOwnedBy,
  type SourceToDelete,
} from '@/lib/notebooks/notebookStore'
import { removeSourceFromFileSearchStore } from './removeSourceFromFileSearchStore'

export type SourceDeletion =
  | { outcome: 'deleted' }
  | { outcome: 'noSuchSource' }
  | { outcome: 'notDeleted'; message: string }

/** Why a deletion stopped where it did, in words its owner can act on. */
const COULD_NOT_BE_REMOVED = {
  fromTheSearchIndex:
    'This source could not be removed from the search index. Nothing was deleted; try again in a moment.',
  fromStorage:
    'The uploaded file could not be removed from storage. Nothing was deleted; try again in a moment.',
} as const

/**
 * Deletes one source: what is indexed of it, what is stored of it, and then its row.
 *
 * Outside in, and a step that fails stops the whole thing. The row is the only handle this
 * application has on either of the other two, so a row deleted first and a removal that then
 * failed would leave a document nobody can find still answering questions, and a file nobody can
 * reach still stored - which is why the cheap write is the one that goes last.
 *
 * A source that is not this owner's is answered as one that is not there.
 */
export async function deleteSourceFromNotebook(
  ownerId: string,
  sourceId: string,
): Promise<SourceDeletion> {
  const source = await getSourceToDeleteOwnedBy(ownerId, sourceId)

  if (!source) {
    return { outcome: 'noSuchSource' }
  }

  const stopped = await removeWhatIsKeptOutside(source)

  if (stopped) {
    return { outcome: 'notDeleted', message: stopped }
  }

  await deleteSourceOwnedBy(ownerId, sourceId)

  return { outcome: 'deleted' }
}

/**
 * Takes away everything of one source that is kept outside this database, and answers with what
 * stopped it - or with nothing at all when there is nothing of it left out there.
 *
 * A notebook with no store of its own can hold nothing indexed, and a pasted source has no file,
 * so either step is skipped when there is nowhere for it to act. What is never skipped is the
 * store call for a source whose document was never written down: a source can be indexed while
 * that column is still null, and going by the display name is what reaches it anyway.
 */
async function removeWhatIsKeptOutside(source: SourceToDelete): Promise<string | null> {
  const { fileSearchStoreName } = source.notebook

  if (fileSearchStoreName) {
    try {
      await removeSourceFromFileSearchStore(fileSearchStoreName, source.id)
    } catch (failure) {
      // What the owner is shown says which step; what an operator needs is the cause underneath
      // it, which nothing else on this path records.
      console.error(`the search index kept what it held of the source ${source.id}`, failure)

      return COULD_NOT_BE_REMOVED.fromTheSearchIndex
    }
  }

  if (source.blobPathname) {
    try {
      await deleteStoredPdf(source.blobPathname)
    } catch (failure) {
      console.error(`the stored file of the source ${source.id} was kept`, failure)

      return COULD_NOT_BE_REMOVED.fromStorage
    }
  }

  return null
}
