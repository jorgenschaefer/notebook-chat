import { describe, expect, it } from 'vitest'
import type { Citation } from '@/lib/notebooks/notebookStore'
import { placeCitationMarkersInAnswer } from './citationMarkers'

/**
 * An answer with two sentences and two umlauts, so that a byte counted as a character lands
 * somewhere visibly wrong. The first sentence is 37 characters and 39 bytes; the whole answer is
 * 59 characters and 61 bytes.
 */
const THE_ANSWER = 'Die Bögen über dem Tal wurden gelegt. Sie tragen die Rinne.'
const AFTER_THE_FIRST_SENTENCE = 39
const AFTER_THE_ANSWER = 61

let written = 0

const aCitation = (overrides: Partial<Citation> = {}): Citation => ({
  id: `citation-${(written += 1)}`,
  source: { id: 'src-aqueducts', title: 'Aqueducts.pdf', kind: 'PDF' },
  pageNumber: 16,
  citedText: 'Laid in courses of tufa.',
  startIndex: 0,
  endIndex: AFTER_THE_FIRST_SENTENCE,
  ...overrides,
})

/**
 * The answer as it reads with its markers written in, which is what a reader sees.
 *
 * The offsets count characters, so writing the markers in is slicing the answer at them - which
 * is the whole of what a caller has to do with them, and so the clearest thing to assert on.
 */
const asRead = (answer: string, citations: Citation[]) => {
  const placed = placeCitationMarkersInAnswer(answer, citations)
  let read = 0

  const marked = placed.map(({ number, offset }) => {
    const upToHere = answer.slice(read, offset)
    read = offset

    return `${upToHere}[${number}]`
  })

  return marked.join('') + answer.slice(read)
}

describe('an answer nothing was grounded in', () => {
  it('is marked nowhere, and so reads as itself', () => {
    expect(placeCitationMarkersInAnswer(THE_ANSWER, [])).toEqual([])
    expect(asRead(THE_ANSWER, [])).toBe(THE_ANSWER)
  })
})

describe('a marker on an answer', () => {
  it('lands where the stretch it grounds ends, counted in the bytes the answer encodes to', () => {
    // Thirty-nine bytes is thirty-seven characters here. Counted as characters the marker would
    // land two letters into the next sentence, which is the whole of what this pins.
    expect(asRead(THE_ANSWER, [aCitation()])).toBe(
      'Die Bögen über dem Tal wurden gelegt.[1] Sie tragen die Rinne.',
    )
  })

  it('lands at the end of the answer when that is where its stretch ends', () => {
    expect(asRead(THE_ANSWER, [aCitation({ endIndex: AFTER_THE_ANSWER })])).toBe(`${THE_ANSWER}[1]`)
  })

  it('carries the citation it stands for, so a reader can open what it points at', () => {
    const citation = aCitation()

    expect(placeCitationMarkersInAnswer(THE_ANSWER, [citation])).toEqual([
      { number: 1, citation, offset: 37 },
    ])
  })
})

describe('the markers on one answer', () => {
  it('are numbered from one, in the order a reader meets them', () => {
    expect(
      asRead(THE_ANSWER, [
        aCitation({ endIndex: AFTER_THE_FIRST_SENTENCE }),
        aCitation({ endIndex: AFTER_THE_ANSWER }),
      ]),
    ).toBe('Die Bögen über dem Tal wurden gelegt.[1] Sie tragen die Rinne.[2]')
  })

  it('stand side by side when two stretches end at the same place', () => {
    expect(
      asRead(THE_ANSWER, [aCitation(), aCitation({ startIndex: 20 })]),
    ).toBe('Die Bögen über dem Tal wurden gelegt.[1][2] Sie tragen die Rinne.')
  })

  it('stand somewhere in the answer and nowhere past its end, however many of them there are', () => {
    const placed = placeCitationMarkersInAnswer(THE_ANSWER, [
      aCitation(),
      aCitation({ endIndex: 4 }),
      aCitation({ endIndex: AFTER_THE_ANSWER }),
    ])

    expect(placed.map(({ offset }) => offset)).toEqual([37, 37, THE_ANSWER.length])
  })
})

describe('an answer carrying a character a decoder is tempted to swallow', () => {
  it('keeps it, whether or not the answer opens with one', () => {
    // A zero-width no-break space at the front of a stretch is a byte order mark to a decoder
    // that is looking for one, and it is dropped rather than decoded. It is a character of the
    // answer here, and one taken out of the front moves every offset counted from there.
    expect(asRead('﻿Die Bögen', [])).toBe('﻿Die Bögen')
    expect(asRead('a﻿b', [aCitation({ endIndex: 1 })])).toBe('a[1]﻿b')
  })
})

describe('a stretch that ends part way through a character', () => {
  it('is measured to the end of that character, so no letter of the answer comes apart', () => {
    // Six bytes into this answer is the middle of the umlaut, and an offset left there would cut
    // it in two - leaving a replacement character on both sides of the marker, two letters the
    // reader never wrote in place of the one they did.
    expect(asRead('Die Bögen', [aCitation({ endIndex: 6 })])).toBe('Die Bö[1]gen')
    expect(placeCitationMarkersInAnswer('Die Bögen', [aCitation({ endIndex: 6 })])[0].offset).toBe(6)
  })
})

describe('a stretch that ends somewhere the answer does not reach', () => {
  it('puts its marker at the end of the answer rather than past it', () => {
    expect(asRead(THE_ANSWER, [aCitation({ endIndex: 9_000 })])).toBe(`${THE_ANSWER}[1]`)
  })

  it('puts its marker no further back than the one before it, whatever order it arrives in', () => {
    // Read in the order they are numbered, so a stretch ending earlier than the one before it
    // could only walk the answer backwards. It joins the marker in front of it instead.
    expect(
      asRead(THE_ANSWER, [aCitation({ endIndex: AFTER_THE_ANSWER }), aCitation({ endIndex: 4 })]),
    ).toBe(`${THE_ANSWER}[1][2]`)
  })
})
