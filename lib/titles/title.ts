/**
 * @file The one rule for the one line of text a user names something by. A notebook and a source
 * are both named this way and are bounded the same, so the rule lives here rather than once per
 * thing that has a name; the subject only decides who the refusal is about.
 */

/** Long enough for a sentence naming a topic, short enough to sit on a card without wrapping. */
export const MAXIMUM_TITLE_LENGTH = 120

/** What is being named, which is all that differs between one title and the next. */
export type TitleSubject = 'notebook' | 'source'

/**
 * The characters a title may not carry: a NUL byte cannot be stored in a Postgres text column at
 * all; a control character, a line separator or a next-line control breaks the single line a top
 * bar and a card have room for; and a bidirectional override reverses the rendering of
 * everything after it, which on the one string a user controls is a way to make a title read as
 * something it is not. Refused rather than stripped, so that what is stored is what was
 * submitted and the reader is told rather than quietly corrected.
 */
const NOT_A_SINGLE_LINE_OF_PLAIN_TEXT =
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/

export type TitleReading = { accepted: true; title: string } | { accepted: false; message: string }

/**
 * The title something may be named by, read out of whatever was submitted.
 *
 * Takes `unknown` because both ends call it: the browser hands it what was typed, and the route
 * hands it a field off a parsed request body, which is a string only if the caller felt like
 * sending one. Trimmed here and nowhere else, so the title that is stored is the title that was
 * measured - a hundred and twenty characters of which twenty are trailing blanks is not a title
 * a length limit should be spent on.
 */
export function readTitle(submitted: unknown, of: TitleSubject): TitleReading {
  const title = typeof submitted === 'string' ? submitted.trim() : ''

  if (!title) {
    return { accepted: false, message: `Give the ${of} a title.` }
  }

  if (NOT_A_SINGLE_LINE_OF_PLAIN_TEXT.test(title)) {
    return { accepted: false, message: `A ${of} title has to be a single line of plain text.` }
  }

  // Counted in characters as a reader counts them: a title of emoji is half as long again in the
  // units a string stores, and a limit stated in characters should not say otherwise.
  if ([...title].length > MAXIMUM_TITLE_LENGTH) {
    return {
      accepted: false,
      message: `A ${of} title is at most ${MAXIMUM_TITLE_LENGTH} characters.`,
    }
  }

  return { accepted: true, title }
}
