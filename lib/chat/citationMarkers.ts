import type { Citation } from '@/lib/notebooks/notebookStore'

/** A citation as a reader meets it: the number its marker carries, and what it points at. */
export interface NumberedCitation {
  number: number
  citation: Citation
}

/** A stretch of an answer, and the markers standing at the end of it. */
export interface AnswerPart {
  text: string
  markers: NumberedCitation[]
}

/**
 * An answer cut into the stretches its markers stand between, numbered as a reader meets them.
 *
 * Nothing is read out of the answer to find these places. The citations were written down with
 * the offsets the model reported for them, so the markers land where they landed the first time
 * however often the page is reloaded, and a number or a bracket the model wrote into its own
 * prose is prose rather than a citation.
 *
 * The offsets count bytes into the answer's UTF-8 encoding rather than characters, which is what
 * the encoder here is for: a German answer is full of characters that weigh two bytes, and every
 * marker after the first of them would otherwise stand a letter or two adrift.
 *
 * The citations arrive in the order their markers are read in, which is the order they are
 * numbered in. One arriving out of that order joins the marker in front of it rather than
 * sending the answer backwards.
 */
export function placeCitationMarkersInAnswer(answer: string, citations: Citation[]): AnswerPart[] {
  const encoded = new TextEncoder().encode(answer)
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  const parts: AnswerPart[] = []
  let read = 0

  citations.forEach((citation, met) => {
    const marker = { number: met + 1, citation }
    const endsAt = endOfTheCharacterAt(encoded, Math.max(citation.endIndex, read))
    const standingHere = parts.at(-1)

    // Two stretches ending at one place put their markers side by side rather than with an empty
    // stretch of answer between them.
    if (standingHere && endsAt === read) {
      standingHere.markers.push(marker)
      return
    }

    parts.push({ text: decoder.decode(encoded.subarray(read, endsAt)), markers: [marker] })
    read = endsAt
  })

  if (read < encoded.length) {
    parts.push({ text: decoder.decode(encoded.subarray(read)), markers: [] })
  }

  return parts
}

/**
 * The offset moved on to the end of whatever character it lands inside of.
 *
 * A character outside ASCII is several bytes, and an offset falling between them would cut it in
 * two: decoded, each half becomes a replacement character, so a reader is shown two characters
 * neither they nor the model ever wrote in place of the one that was there. The marker goes
 * after the whole character instead, which is the last one the stretch reached into.
 */
function endOfTheCharacterAt(encoded: Uint8Array, offset: number): number {
  let ends = offset

  // Every byte after the first of a character has its top two bits set to one and zero, and no
  // first byte does, so this walks off the end of exactly the character the offset fell inside.
  while (ends < encoded.length && (encoded[ends] & 0b1100_0000) === 0b1000_0000) {
    ends++
  }

  return ends
}
