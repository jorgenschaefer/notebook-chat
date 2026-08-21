import {
  deleteDocumentFromFileSearchStore,
  findDocumentsDisplayedAs,
} from '@/lib/gemini/fileSearchStore'

/**
 * Takes whatever a store holds under one source's name out of it - normally the one document
 * indexed for that source, nothing at all when none was, and more than one only if something went
 * wrong upstream.
 *
 * Found by the name the document is displayed under rather than by the name the store gave it,
 * because the two are not always both known. A document is uploaded before its store-given name
 * can be written down, so an attempt that died in between leaves a document nothing points at -
 * and that is exactly the document a caller means to be rid of.
 */
export async function removeSourceFromFileSearchStore(
  storeName: string,
  sourceId: string,
): Promise<void> {
  for (const document of await findDocumentsDisplayedAs(storeName, sourceId)) {
    await deleteDocumentFromFileSearchStore(document.name)
  }
}
