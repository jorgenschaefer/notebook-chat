import { describe, expect, it } from 'vitest'
import { locateCitedPassageInSourceText } from './citedPassage'

/**
 * Pasted prose as it is actually pasted: paragraphs separated by a blank line, a line wrapped
 * mid-sentence, and the double space somebody's typing habit puts after a full stop. The index
 * hands the passage back in whitespace of its own choosing, so both sides have runs to flatten.
 */
const THE_STORED_TEXT = [
  'Frontinus took charge of the water supply in 97.  Nine aqueducts served the city by then.',
  '',
  'The arches of the Aqua Claudia were laid',
  'in courses of tufa, and were faced with brick.',
].join('\n')

describe('a cited passage found in the text its source stored', () => {
  it('is the passage itself, with what stands on either side of it', () => {
    expect(
      locateCitedPassageInSourceText(THE_STORED_TEXT, 'Frontinus took charge of the water supply'),
    ).toEqual({
      before: '',
      passage: 'Frontinus took charge of the water supply',
      after: THE_STORED_TEXT.slice('Frontinus took charge of the water supply'.length),
    })
  })

  it('reads back exactly as the stored text has it, whichever way round it is put together', () => {
    const found = locateCitedPassageInSourceText(THE_STORED_TEXT, 'in courses of tufa')

    expect(found && found.before + found.passage + found.after).toBe(THE_STORED_TEXT)
  })

  it('is found though the stored text runs it across lines and the passage came back on one', () => {
    // How the passage comes back: the index returns the chunk it embedded, whose line breaks and
    // runs of spaces are its own rather than the document's. A comparison that took them
    // literally would find nothing in exactly the case this exists for.
    const found = locateCitedPassageInSourceText(
      THE_STORED_TEXT,
      'The arches of the Aqua Claudia were laid in courses of tufa',
    )

    expect(found?.passage).toBe('The arches of the Aqua Claudia were laid\nin courses of tufa')
  })

  it('is found though the passage came back padded and doubly spaced', () => {
    const found = locateCitedPassageInSourceText(THE_STORED_TEXT, '  Nine  aqueducts   served \n')

    expect(found?.passage).toBe('Nine aqueducts served')
  })

  it('is found though the stored text is the one with the run of whitespace in it', () => {
    const found = locateCitedPassageInSourceText(
      THE_STORED_TEXT,
      'in 97. Nine aqueducts served',
    )

    expect(found?.passage).toBe('in 97.  Nine aqueducts served')
  })

  it('is found across a blank line, which is what a pasted paragraph break looks like', () => {
    const found = locateCitedPassageInSourceText(
      THE_STORED_TEXT,
      'by then. The arches of the Aqua Claudia',
    )

    expect(found?.passage).toBe('by then.\n\nThe arches of the Aqua Claudia')
  })
})

describe('a cited passage that is nowhere in the text its source stored', () => {
  it('is not located, which is what chunking makes of a passage more often than not', () => {
    expect(locateCitedPassageInSourceText(THE_STORED_TEXT, 'The Aqua Marcia ran to the Capitol')).toBeNull()
  })

  it('is not located when there is no passage to look for', () => {
    expect(locateCitedPassageInSourceText(THE_STORED_TEXT, '   \n ')).toBeNull()
  })

  it('is not located when the source stored nothing to look in', () => {
    expect(locateCitedPassageInSourceText('', 'in courses of tufa')).toBeNull()
  })
})
