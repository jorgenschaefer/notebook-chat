/**
 * @file The one rule for whether a block of text a user wrote can be stored at all. A pasted
 * document and a typed question are both held in a Postgres text column and are both bounded the
 * same way, so the rule lives here rather than once per thing that is written; what a reader is
 * told about it stays with whoever asked for the text, because the two are asked for differently.
 *
 * It is deliberately not the rule a title is held to. A title is one line and refuses far more
 * than this - line breaks, control characters, the overrides that reverse how it renders - none
 * of which a document or a question has any business refusing.
 */

/**
 * A NUL byte, which a Postgres text column cannot hold at all. Everything else a real document is
 * laid out with stays: line breaks, tabs, the form feed a page break arrives as.
 */
const CANNOT_BE_STORED = /\u0000/

/** Whether this text can be written down, or carries the one character that stops it. */
export function canBeStored(text: string): boolean {
  return !CANNOT_BE_STORED.test(text)
}
