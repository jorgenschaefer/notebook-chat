import { findDocumentsDisplayedAs } from '@/lib/gemini/fileSearchStore'

/**
 * How many times the store is asked before the wait is given up on. Twenty polls a second apart
 * is generous for a paste and comfortable for a book-length PDF, and it leaves the consumer far
 * inside the time a function is allowed to run.
 */
export const INDEXING_POLL_ATTEMPTS = 20

const MILLISECONDS_BETWEEN_INDEXING_POLLS = 1_000

/**
 * Waits until the store has finished with the document uploaded under this display name, and
 * answers with the document's own name.
 *
 * The upload call reports success as soon as the bytes are accepted, which is before any of them
 * have been embedded and is no promise that they ever will be - a document can sit in the store
 * reporting that indexing failed, carrying no reason at all. So the store is asked rather than
 * the upload believed, and everything short of an active document is a failure the caller has to
 * deal with: an inactive document is not a source anybody can be answered from.
 */
export async function awaitIndexedDocument(
  storeName: string,
  displayName: string,
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const [document, ...alsoDisplayedAs] = await findDocumentsDisplayedAs(storeName, displayName)

    if (alsoDisplayedAs.length) {
      throw new Error(`more than one document in ${storeName} is displayed as ${displayName}`)
    }

    if (document?.state === 'STATE_ACTIVE') {
      return document.name
    }

    if (document?.state === 'STATE_FAILED') {
      throw new Error(`the store reports that indexing the document displayed as ${displayName} failed`)
    }

    if (attempt === INDEXING_POLL_ATTEMPTS) {
      throw new Error(
        `the document displayed as ${displayName} was still not indexed after ${attempt} attempts`,
      )
    }

    // A document that is not listed at all is treated as one still being worked on: the store
    // takes a moment to show an upload it has already accepted.
    await new Promise((carryOn) => setTimeout(carryOn, MILLISECONDS_BETWEEN_INDEXING_POLLS))
  }
}
