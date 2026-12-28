import { GoogleGenAI } from '@google/genai'

// Built on first use rather than on import: the modules that reach Gemini are imported by tests
// that stub this edge and by a route table that only asks each handler to refuse a stranger,
// neither of which has an API key nor any business needing one.
let client: GoogleGenAI | undefined

// Said out loud because the SDK's own default is `v1`, which does not serve every model that
// `GEMINI_CHAT_MODEL` may name.
const API_VERSION = 'v1beta'

/**
 * The Gemini client, which nothing outside `lib/gemini` builds or holds. The key is read here
 * and read nowhere else, so there is one place it can escape from and one place to look when it
 * is missing.
 */
export function geminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY

  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set; the application cannot reach Gemini.')
  }

  return (client ??= new GoogleGenAI({ apiKey, apiVersion: API_VERSION }))
}
