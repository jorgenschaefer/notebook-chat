import { addSourceToNotebook, type SourceAddition } from './addSourceToNotebook'

/**
 * Adds a PDF to a notebook as a source, before a byte of the file itself has been sent.
 *
 * The row comes first so that every stored object has a record that owns it: the pathname the
 * file will be written to is derived from this row's id, so there is nowhere for a browser to
 * upload to until the row exists. Nothing is published for ingestion here - there is nothing
 * stored to ingest yet - and the source stays `PENDING` until the browser says the file has
 * landed. An upload that is abandoned in between leaves the row behind for its owner to delete.
 */
export async function addUploadedPdfSourceToNotebook(
  ownerId: string,
  notebookId: string,
  filename: string,
): Promise<SourceAddition> {
  return addSourceToNotebook(ownerId, notebookId, { title: filename, kind: 'PDF' })
}
