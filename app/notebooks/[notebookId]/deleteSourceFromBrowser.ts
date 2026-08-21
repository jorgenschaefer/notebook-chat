import { askTheServerToRemove } from '../askTheServerToRemove'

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
  const removal = await askTheServerToRemove(
    `/api/sources/${encodeURIComponent(sourceId)}`,
    THE_SOURCE_COULD_NOT_BE_DELETED,
  )

  return removal.removed ? { deleted: true } : { deleted: false, message: removal.message }
}
