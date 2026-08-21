import { describe, expect, it } from 'vitest'
import { MAXIMUM_QUESTION_LENGTH, readAskedQuestion } from './askedQuestion'

describe('a question somebody asks of their notebook', () => {
  it('is what they typed, with the blanks around it left off', () => {
    expect(readAskedQuestion({ question: '  Who built the aqueducts?  ' })).toEqual({
      accepted: true,
      question: 'Who built the aqueducts?',
    })
  })

  it('is as long as a question with a passage quoted into it needs to be', () => {
    const asLongAsAllowed = 'a'.repeat(MAXIMUM_QUESTION_LENGTH)

    expect(readAskedQuestion({ question: asLongAsAllowed })).toEqual({
      accepted: true,
      question: asLongAsAllowed,
    })
  })

  it('is counted in characters a reader sees, not in the bytes they are stored as', () => {
    // An emoji is one character and four bytes: counting bytes would refuse this a quarter of
    // the way through what the reader was told they could type.
    const asLongAsAllowed = '\u{1F3DB}'.repeat(MAXIMUM_QUESTION_LENGTH)

    expect(readAskedQuestion({ question: asLongAsAllowed })).toMatchObject({ accepted: true })
  })
})

describe('a question that cannot be asked', () => {
  it('is one with nothing in it, which there is nothing to answer', () => {
    expect(readAskedQuestion({ question: '   ' })).toEqual({
      accepted: false,
      message: 'Type a question about the sources in this notebook.',
    })
  })

  it('is one that was never sent, whatever arrived in its place', () => {
    for (const submitted of [null, undefined, {}, 'a question', { question: 42 }]) {
      expect(readAskedQuestion(submitted)).toMatchObject({ accepted: false })
    }
  })

  it('is one longer than a question is allowed to be', () => {
    expect(readAskedQuestion({ question: 'a'.repeat(MAXIMUM_QUESTION_LENGTH + 1) })).toEqual({
      accepted: false,
      message: 'A question is at most 2,000 characters.',
    })
  })

  it('is one carrying a character the conversation could not be stored with', () => {
    expect(readAskedQuestion({ question: 'Who built them?\u0000' })).toEqual({
      accepted: false,
      message: 'Type a question in plain text: this carries a character that cannot be stored.',
    })
  })
})
