import { describe, expect, it } from 'vitest'
import { canBeStored } from './storableText'

describe('text somebody wrote', () => {
  it('can be stored when it is text, however it is laid out', () => {
    expect(canBeStored('The arches\nwere laid\tin courses.\f Page two.')).toBe(true)
  })

  it('cannot be stored when it carries a NUL byte, which no text column holds', () => {
    expect(canBeStored('The arches\u0000were laid in courses.')).toBe(false)
  })
})
