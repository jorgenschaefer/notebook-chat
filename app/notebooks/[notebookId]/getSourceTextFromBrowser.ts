import type { StoredSourceText } from '@/lib/notebooks/notebookStore'

/**
 * How long the text is waited for. A source's stored body can run to a couple of hundred
 * thousand characters, which is a moment on a slow connection and no longer than that.
 */
const BEFORE_THE_TEXT_IS_GIVEN_UP_ON_MS = 10_000

/**
 * The text one source stored, or nothing at all when it does not come back.
 *
 * Nothing is what a reader is told about either way: the passage they clicked is already on the
 * screen and is what verifies the claim, and the text around it is what turns it from a quotation
 * into something they can see in place. Missing it is a panel with less in it rather than an
 * error worth interrupting anybody about.
 */
export async function getSourceTextFromBrowser(
  sourceId: string,
): Promise<StoredSourceText | null> {
  const response = await fetch(`/api/sources/${encodeURIComponent(sourceId)}/text`, {
    signal: AbortSignal.timeout(BEFORE_THE_TEXT_IS_GIVEN_UP_ON_MS),
  }).catch(() => null)

  if (!response?.ok) {
    return null
  }

  const answered = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>
  const { source } = answered

  // The text is our own route's to compose, so what arrives is checked for naming a source and
  // carrying a body, and trusted for the rest: anything else came from something that is not
  // this application, and there is nothing in it to read a passage against. Both are checked
  // because both are what a source is here, and a caller handed one missing either would be
  // holding something that is not the thing its type says it is.
  const { id, textBody } = (source ?? {}) as Partial<StoredSourceText>

  return typeof id === 'string' && typeof textBody === 'string' ? { id, textBody } : null
}
