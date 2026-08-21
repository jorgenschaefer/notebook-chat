/**
 * @file The thin edge over Gemini's File Search API, and the only module that touches the SDK.
 * It carries the calls the application makes and almost no decisions of its own, so that
 * everything with a decision in it can be tested against a stub of this file. The calls that
 * only send something and wait are left untested, because there is nothing behind them but the
 * network; the two that read an answer back and say what it meant are not, because that reading
 * is a decision like any other.
 */
import { ApiError } from '@google/genai'
import { geminiClient } from './geminiClient'

/**
 * What the store reports about a document it was given. `STATE_PENDING` means it is still being
 * embedded; `STATE_FAILED` carries no reason, code or message, so the step is all a caller has
 * to go on.
 */
export interface IndexedDocument {
  /** The document's own resource name, which is what deletes it. */
  name: string
  state: 'STATE_UNSPECIFIED' | 'STATE_PENDING' | 'STATE_ACTIVE' | 'STATE_FAILED'
}

/** A document on its way into a store: what it is called there, and what it holds. */
export interface DocumentToIndex {
  /** Shown to nobody; it is how a citation finds its way back to a local record. */
  displayName: string
  contents: Blob
}

/**
 * Creates a store and answers with the name Gemini gave it. The name is assigned by the service,
 * so a caller cannot know it before asking - which is why two callers racing to give one notebook
 * a store must both create before either can find out it lost.
 */
export async function createFileSearchStore(displayName: string): Promise<string> {
  const store = await geminiClient().fileSearchStores.create({ config: { displayName } })

  if (!store.name) {
    throw new Error('Gemini created a File Search store but named it nothing')
  }

  return store.name
}

/** What the API answers about a resource it does not hold. */
const NOT_FOUND = 404

/**
 * Removes a store and everything indexed in it. A store that is not there is already in the
 * state asked for, exactly as a Blob pathname with nothing behind it is.
 *
 * That reading is the whole reason this call is not a bare relay: the answer to a deletion can
 * go missing after the store has acted on it, which leaves a notebook naming a store that no
 * longer exists. Refusing the next attempt would fail it on its first step for ever, and the
 * notebook could then never be deleted at all.
 */
export async function deleteFileSearchStore(storeName: string): Promise<void> {
  try {
    await geminiClient().fileSearchStores.delete({ name: storeName, config: { force: true } })
  } catch (refusal) {
    if (!(refusal instanceof ApiError) || refusal.status !== NOT_FOUND) {
      throw refusal
    }
  }
}

/**
 * Hands a document to a store to embed and index. It returns once the bytes are accepted, which
 * is well before the document is queryable - and success here is no promise that it ever will
 * be, so a caller has to ask the store afterwards.
 */
export async function uploadDocumentToFileSearchStore(
  storeName: string,
  document: DocumentToIndex,
): Promise<void> {
  await geminiClient().fileSearchStores.uploadToFileSearchStore({
    fileSearchStoreName: storeName,
    file: document.contents,
    config: { displayName: document.displayName, mimeType: document.contents.type },
  })
}

/**
 * Every document in a store carrying the given display name - normally one, none once it has
 * been deleted, and more than one only if something went wrong upstream. The display name is the
 * only handle the caller has: the resource name is assigned at upload and mangled from it.
 */
export async function findDocumentsDisplayedAs(
  storeName: string,
  displayName: string,
): Promise<IndexedDocument[]> {
  const documents = await geminiClient().fileSearchStores.documents.list({ parent: storeName })
  const found: IndexedDocument[] = []

  for await (const document of documents) {
    if (document.displayName === displayName && document.name) {
      found.push({ name: document.name, state: document.state ?? 'STATE_UNSPECIFIED' })
    }
  }

  return found
}

/** Removes one document from the store that holds it. */
export async function deleteDocumentFromFileSearchStore(documentName: string): Promise<void> {
  await geminiClient().fileSearchStores.documents.delete({ name: documentName })
}
