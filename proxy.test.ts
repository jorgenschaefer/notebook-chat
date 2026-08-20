import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import proxy, { config } from './proxy'

const applicationUrl = 'https://notebooklm.example/api/notebooks'

function request(
  method: string,
  headers: Record<string, string>,
  url = applicationUrl,
): NextRequest {
  return new NextRequest(url, { method, headers: { host: 'notebooklm.example', ...headers } })
}

function isRefused(response: Response): boolean {
  return response.status === 403
}

describe('a mutating request', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'is refused before it reaches a handler when %s comes from another site',
    (method) => {
      expect(isRefused(proxy(request(method, { origin: 'https://attacker.example' })))).toBe(true)
    },
  )

  it('is refused with no word about what it was asking for', async () => {
    const response = proxy(request('DELETE', { origin: 'https://attacker.example' }))

    await expect(response.json()).resolves.toEqual({
      message: 'This request did not come from this site.',
    })
  })

  it('is let through when it comes from the application itself', () => {
    expect(isRefused(proxy(request('POST', { origin: 'https://notebooklm.example' })))).toBe(false)
  })

  it('is let through when it names no origin at all, as a request from no browser does', () => {
    expect(isRefused(proxy(request('POST', {})))).toBe(false)
  })

  it('is judged by the host the platform forwarded, not by the one the request was rewritten to', () => {
    const forwarded = {
      origin: 'https://notebooklm.example',
      'x-forwarded-host': 'notebooklm.example',
      'x-forwarded-proto': 'https',
      host: 'an-internal-host.vercel.app',
    }

    expect(isRefused(proxy(request('POST', forwarded, 'https://an-internal-host.vercel.app/api')))).toBe(
      false,
    )
  })

  it('is refused when only the scheme differs, since a plaintext origin is not this site', () => {
    expect(isRefused(proxy(request('POST', { origin: 'http://notebooklm.example' })))).toBe(true)
  })

  it('is refused when the origin merely begins with this site, as a lookalike host does', () => {
    expect(
      isRefused(proxy(request('POST', { origin: 'https://notebooklm.example.attacker.test' }))),
    ).toBe(true)
  })
})

describe('a request that changes nothing', () => {
  it.each(['GET', 'HEAD'])('is let through even when %s comes from another site', (method) => {
    expect(isRefused(proxy(request(method, { origin: 'https://attacker.example' })))).toBe(false)
  })
})

describe('the paths the check runs on', () => {
  it('leaves out only what a browser cannot post to, so no route slips out from behind it', () => {
    // Every exclusion here takes requests out from behind the check above, so this list is a
    // security decision: these three are static assets the framework serves and nothing else.
    expect(config.matcher).toEqual(['/((?!_next/static|_next/image|favicon.ico).*)'])
  })
})
