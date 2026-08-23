import { describe, expect, it } from 'vitest'
import { filesUnder } from './projectFiles'

describe('the files under a directory', () => {
  it('are every file there is, however deep, where no extension is named', () => {
    expect(filesUnder('app')).toContain('app/notebooks/page.tsx')
    expect(filesUnder('app')).toContain('app/globals.css')
  })

  it('are only the extensions named, where some are', () => {
    expect(filesUnder('app', ['.css'])).toEqual(['app/globals.css'])
  })

  // What a check over a directory is worth rests on this: a directory nobody produced, or one
  // renamed out from under a caller, would otherwise be an empty answer, and every rule asserted
  // over it would hold of nothing and report itself clean.
  it('are not an empty answer for a directory that is not there', () => {
    expect(() => filesUnder('app/nothing-of-the-sort')).toThrow(/ENOENT/)
  })
})
