import { describe, expect, it } from 'vitest'
import { MAXIMUM_PASTED_BODY_LENGTH, readPastedTextSource } from './pastedTextSource'

describe('a block of text somebody pasted in', () => {
  it('is a source under the title they gave it', () => {
    expect(
      readPastedTextSource({ title: '  Aqueduct maintenance\n', body: '  The arches were … ' }),
    ).toEqual({
      accepted: true,
      source: { title: 'Aqueduct maintenance', body: 'The arches were …' },
    })
  })

  it('may run to two hundred thousand characters', () => {
    const longest = 'a'.repeat(MAXIMUM_PASTED_BODY_LENGTH)

    expect(readPastedTextSource({ title: 'A long one', body: longest })).toEqual({
      accepted: true,
      source: { title: 'A long one', body: longest },
    })
  })

  it('keeps the line breaks that make it a document rather than a title', () => {
    expect(readPastedTextSource({ title: 'Notes', body: 'One\nTwo' })).toEqual({
      accepted: true,
      source: { title: 'Notes', body: 'One\nTwo' },
    })
  })

  it.each([
    ['a tab, which is how a table arrives', 'Arch\tCourse'],
    ['a carriage return, which is how a Windows document arrives', 'One\r\nTwo'],
    ['a form feed, which is how a page break arrives', 'Page one\fPage two'],
  ])('keeps the rest of what a real document is laid out with: %s', (_case, body) => {
    expect(readPastedTextSource({ title: 'Notes', body })).toMatchObject({ accepted: true })
  })
})

describe('a paste carrying a byte no text column will hold', () => {
  it('is refused rather than sent to a database that will reject it', () => {
    expect(readPastedTextSource({ title: 'Notes', body: 'before\u0000after' })).toEqual({
      accepted: false,
      message: 'Paste plain text: this carries a character that cannot be stored.',
    })
  })

  it('is refused wherever the byte sits, including where trimming would hide it', () => {
    expect(readPastedTextSource({ title: 'Notes', body: '\u0000' })).toMatchObject({
      accepted: false,
      message: 'Paste plain text: this carries a character that cannot be stored.',
    })
  })
})

describe('a block of text that cannot become a source', () => {
  it.each([
    ['nothing at all', ''],
    ['blanks and nothing else', ' \n\t '],
    ['not a string, as a request body may send', { body: 'The arches were …' }],
  ])('is refused with something to fix: %s', (_case, body) => {
    expect(readPastedTextSource({ title: 'Aqueduct maintenance', body })).toEqual({
      accepted: false,
      message: 'Paste the text you want to ask questions about.',
    })
  })

  it('is refused when it runs past two hundred thousand characters', () => {
    expect(
      readPastedTextSource({
        title: 'A long one',
        body: 'a'.repeat(MAXIMUM_PASTED_BODY_LENGTH + 1),
      }),
    ).toEqual({
      accepted: false,
      message: 'Pasted text is at most 200,000 characters.',
    })
  })

  it('is refused when it has no title, with the refusal the title itself composed', () => {
    expect(readPastedTextSource({ title: '   ', body: 'The arches were …' })).toEqual({
      accepted: false,
      message: 'Give the source a title.',
    })
  })

  it('is refused for its title before its body, so the first thing on the form answers first', () => {
    expect(readPastedTextSource({ title: '', body: '' })).toEqual({
      accepted: false,
      message: 'Give the source a title.',
    })
  })

  it('is refused when what was submitted is not an object at all', () => {
    expect(readPastedTextSource('Aqueduct maintenance')).toEqual({
      accepted: false,
      message: 'Give the source a title.',
    })
  })
})
