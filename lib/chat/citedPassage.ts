/** A cited passage where it sits in the text its source stored, and what stands around it. */
export interface CitedPassage {
  before: string
  passage: string
  after: string
}

/** Every run of whitespace, which is what the two sides of the comparison disagree about. */
const A_RUN_OF_WHITESPACE = /\s+/g

/**
 * Where in the text a source stored the passage a citation quotes, or nothing when it is not to
 * be found there.
 *
 * Not found is the ordinary outcome rather than a fault. The passage is a chunk the search index
 * made and embedded, and a chunk is cut where the index chose to cut it and rewritten in the
 * whitespace it chose: the two sides are compared with every run of whitespace flattened for
 * exactly that reason, and even then a chunk that was cleaned up further will not be there. The
 * passage is what verifies a claim and the reader already has it; the text around it is a
 * convenience, and going without it is not something to complain to anybody about.
 *
 * What comes back is cut out of the stored text itself rather than out of the flattened
 * comparison, so the passage reads in the source's own lines and spacing.
 */
export function locateCitedPassageInSourceText(
  textBody: string,
  citedText: string,
): CitedPassage | null {
  const wanted = citedText.replace(A_RUN_OF_WHITESPACE, ' ').trim()

  if (!wanted) {
    return null
  }

  const { flattened, storedAt } = flatten(textBody)
  const found = flattened.indexOf(wanted)

  if (found === -1) {
    return null
  }

  const begins = storedAt[found]
  const ends = storedAt[found + wanted.length - 1] + 1

  return {
    before: textBody.slice(0, begins),
    passage: textBody.slice(begins, ends),
    after: textBody.slice(ends),
  }
}

/**
 * The stored text with every run of whitespace flattened to one space, alongside where each
 * character of it came from - which is what turns a match in the flattened text back into a
 * stretch of the text as it was stored.
 */
function flatten(textBody: string): { flattened: string; storedAt: number[] } {
  const flattened: string[] = []
  const storedAt: number[] = []

  for (let at = 0; at < textBody.length; at++) {
    const character = textBody[at]

    if (!/\s/.test(character)) {
      flattened.push(character)
      storedAt.push(at)
      continue
    }

    // One space stands for the whole run. The two arrays are read by one index, so what matters
    // is that a space has an entry beside it at all; where it points is never read, because the
    // passage being looked for is trimmed and so never begins or ends on one.
    if (flattened.at(-1) !== ' ') {
      flattened.push(' ')
      storedAt.push(at)
    }
  }

  return { flattened: flattened.join(''), storedAt }
}
