import { describe, expect, it } from 'vitest'
import { MAXIMUM_NOTEBOOK_TITLE_LENGTH, readNotebookTitle } from './notebookTitle'

describe('a title a notebook can be created under', () => {
  it('is what was typed, once the blanks a paste leaves around it are gone', () => {
    expect(readNotebookTitle('  Roman aqueducts\n')).toEqual({
      accepted: true,
      title: 'Roman aqueducts',
    })
  })

  it('may be as long as a hundred and twenty characters', () => {
    const longest = 'a'.repeat(MAXIMUM_NOTEBOOK_TITLE_LENGTH)

    expect(readNotebookTitle(longest)).toEqual({ accepted: true, title: longest })
  })

  it('counts those characters as the reader counts them, not as the encoding stores them', () => {
    // A hundred and twenty of these are two hundred and forty UTF-16 units, and a limit that
    // counted units would refuse a title the reader can see is a hundred and twenty long.
    const longest = '\u{1f3db}'.repeat(MAXIMUM_NOTEBOOK_TITLE_LENGTH)

    expect(readNotebookTitle(longest)).toEqual({ accepted: true, title: longest })
  })
})

describe('a title a notebook cannot be created under', () => {
  it.each([
    ['nothing at all', ''],
    ['blanks and nothing else', '   \n '],
  ])('is refused with something to fix: %s', (_case, submitted) => {
    expect(readNotebookTitle(submitted)).toEqual({
      accepted: false,
      message: 'Give the notebook a title.',
    })
  })

  it('is refused when it runs past a hundred and twenty characters', () => {
    expect(readNotebookTitle('a'.repeat(MAXIMUM_NOTEBOOK_TITLE_LENGTH + 1))).toEqual({
      accepted: false,
      message: 'A notebook title is at most 120 characters.',
    })
  })

  it.each([
    ['a NUL byte, which the database cannot store at all', 'Roman\u0000aqueducts'],
    ['a line break, which a top bar cannot show', 'Roman\naqueducts'],
    ['a control character with nothing to show for it', 'Roman\u0007aqueducts'],
    ['a line separator, which breaks a line just as surely', 'Roman\u2028aqueducts'],
    ['a next-line control, which is one of those too', 'Roman\u0085aqueducts'],
    ['a right-to-left override, which reverses everything after it', 'Roman\u202eaqueducts'],
  ])('is refused when it carries something that is not text: %s', (_case, submitted) => {
    expect(readNotebookTitle(submitted)).toEqual({
      accepted: false,
      message: 'A notebook title has to be a single line of plain text.',
    })
  })

  it('is refused when it is not a string at all, as a request body may send', () => {
    expect(readNotebookTitle({ title: 'Roman aqueducts' })).toEqual({
      accepted: false,
      message: 'Give the notebook a title.',
    })
  })
})
