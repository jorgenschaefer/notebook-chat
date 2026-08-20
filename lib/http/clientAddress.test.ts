import { describe, expect, it } from 'vitest'
import { getClientAddress } from '@/lib/http/clientAddress'

function headersCarrying(headers: Record<string, string>): Headers {
  return new Headers(headers)
}

describe('the address a request came from', () => {
  it('is the one the platform put in front of the forwarded chain', () => {
    expect(getClientAddress(headersCarrying({ 'x-forwarded-for': '203.0.113.7' }))).toBe(
      '203.0.113.7',
    )
  })

  it('is the leftmost of the chain, the rest of which the client may have written itself', () => {
    expect(
      getClientAddress(headersCarrying({ 'x-forwarded-for': '203.0.113.7, 198.51.100.4' })),
    ).toBe('203.0.113.7')
  })

  it('never comes from a header the platform does not write', () => {
    expect(
      getClientAddress(
        headersCarrying({ 'x-forwarded-for': '203.0.113.7', 'x-real-ip': '198.51.100.4' }),
      ),
    ).toBe('203.0.113.7')
    expect(getClientAddress(headersCarrying({ 'x-real-ip': '198.51.100.4' }))).not.toBe(
      '198.51.100.4',
    )
  })

  it('is one shared unknown address when nothing forwarded it, which counts them together rather than apart', () => {
    expect(getClientAddress(headersCarrying({}))).toBe('unknown')
    expect(getClientAddress(headersCarrying({ 'x-forwarded-for': '  ' }))).toBe('unknown')
  })

  it('is an address or it is nothing: what cannot be one is not carried any further', () => {
    // Whatever this value turns out to be, it is written into a database key and counted
    // against, so a header that is not an address at all must not travel that far.
    for (const notAnAddress of [
      'a'.repeat(4000),
      'not an address',
      "203.0.113.7'; drop table",
      '203.0.113.7:8080',
    ]) {
      expect(getClientAddress(headersCarrying({ 'x-forwarded-for': notAnAddress }))).toBe('unknown')
    }
  })

  it('is carried through for both kinds of address the internet has', () => {
    expect(getClientAddress(headersCarrying({ 'x-forwarded-for': '2001:db8::8a2e:370:7334' }))).toBe(
      '2001:db8::8a2e:370:7334',
    )
    expect(getClientAddress(headersCarrying({ 'x-forwarded-for': '::1' }))).toBe('::1')
  })
})
