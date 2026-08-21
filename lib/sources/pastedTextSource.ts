import { readTitle } from '@/lib/titles/title'

/**
 * Long enough for a paper or a chapter pasted whole, and short enough that one paste cannot fill
 * a notebook's share of the search index by itself.
 */
export const MAXIMUM_PASTED_BODY_LENGTH = 200_000

/**
 * The one character a pasted document may not carry. Everything else a real document is laid out
 * with stays - line breaks, tabs, the form feed a page break arrives as - because a body is not
 * the single line a title is. A NUL byte is different in kind: a Postgres text column cannot hold
 * one at all, so a paste carrying one is refused here rather than failing at the write, where the
 * reader would be told nothing they could act on.
 */
const CANNOT_BE_STORED = /\u0000/

/** A source a user made by pasting: what they called it, and what they pasted. */
export interface PastedTextSource {
  title: string
  body: string
}

export type PastedTextSourceReading =
  | { accepted: true; source: PastedTextSource }
  | { accepted: false; message: string }

/**
 * The source a paste can become, read out of whatever was submitted.
 *
 * Takes `unknown` because both ends call it: the dialog hands it what was typed, and the route
 * hands it a parsed request body, which is an object with these two fields only if the caller
 * felt like sending one. The title is answered for first, because it is the first field on the
 * form and a reader fixes what they are told about from the top.
 */
export function readPastedTextSource(submitted: unknown): PastedTextSourceReading {
  const { title: submittedTitle, body: submittedBody } = (submitted ?? {}) as {
    title?: unknown
    body?: unknown
  }

  const title = readTitle(submittedTitle, 'source')

  if (!title.accepted) {
    return title
  }

  // Trimmed at both ends and nowhere within: the blanks around a paste are an artefact of
  // selecting it, while the line breaks inside are the shape of the document itself.
  const body = typeof submittedBody === 'string' ? submittedBody.trim() : ''

  if (!body) {
    return { accepted: false, message: 'Paste the text you want to ask questions about.' }
  }

  if (CANNOT_BE_STORED.test(body)) {
    return {
      accepted: false,
      message: 'Paste plain text: this carries a character that cannot be stored.',
    }
  }

  // Characters as a reader counts them, matching the title rule: an accented or non-Latin
  // document should not be refused half a paste early for how its encoding stores it.
  if ([...body].length > MAXIMUM_PASTED_BODY_LENGTH) {
    return {
      accepted: false,
      message: `Pasted text is at most ${MAXIMUM_PASTED_BODY_LENGTH.toLocaleString('en-GB')} characters.`,
    }
  }

  return { accepted: true, source: { title: title.title, body } }
}
