import { mkdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  everythingSearchableIn,
  methodsAnsweredBy,
  routeHandlerFilesUnder,
  WHERE_ROUTE_HANDLERS_LIVE,
} from './routeHandlers'

describe('the methods a route file answers', () => {
  it('are the ones it exports a handler of that name for', () => {
    expect(methodsAnsweredBy({ GET: () => {}, POST: () => {} })).toEqual(['GET', 'POST'])
  })

  it('leave out an export that is not a handler, whatever it is called', () => {
    expect(methodsAnsweredBy({ GET: () => {}, DELETE: 'not a handler', maxDuration: 60 })).toEqual([
      'GET',
    ])
  })

  it('include every method the framework will answer a request with, HEAD and OPTIONS among them', () => {
    // Both are answered from an export of that name where a route file has one, which is what
    // makes either a way into the application - and a way in that no check looked for.
    expect(methodsAnsweredBy({ HEAD: () => {}, OPTIONS: () => {} })).toEqual(['HEAD', 'OPTIONS'])
  })
})

describe('where a route handler is looked for', () => {
  it('is anywhere under the application, not only the directory the routes happen to share', () => {
    // Written down and taken away again rather than asserted over what is there: every route
    // this application has today sits under `app/api`, so a search narrowed to that directory
    // would find all of them and say nothing about the one somebody puts down beside them.
    const elsewhere = 'app/a-route-put-down-outside-the-api-directory/route.ts'

    mkdirSync(dirname(elsewhere), { recursive: true })
    writeFileSync(elsewhere, 'export async function GET() {}\n')

    try {
      expect(routeHandlerFilesUnder(WHERE_ROUTE_HANDLERS_LIVE)).toContain(elsewhere)
    } finally {
      // The one file, then the directory it was the only thing in - rather than a recursive
      // sweep of whatever that path turns out to name, which is a delete in the source tree.
      rmSync(elsewhere)
      rmdirSync(dirname(elsewhere))
    }
  })
})

describe('what there is of an answer to search', () => {
  it('is every header and the body, either of which a value could leave in', async () => {
    const readable = await everythingSearchableIn(
      new Response(JSON.stringify({ carried: 'in the body' }), {
        headers: { 'x-carried': 'in a header' },
      }),
    )

    expect(readable).toContain('in a header')
    expect(readable).toContain('in the body')
  })

  it('is the answer as it was sent as well as unescaped, not the unescaped one instead', async () => {
    // An answer may say `%41` and mean those three characters. Reading only what it unescapes to
    // would read it as `A`, and a search for what was actually sent would find nothing.
    const readable = await everythingSearchableIn(Response.json({ note: 'the %41 key' }))

    expect(readable).toContain('the %41 key')
    expect(readable).toContain('the A key')
  })

  it('leaves an escape standing for no plain character alone, rather than mangling it', async () => {
    // A letter written as two escaped bytes is one character, not two: unescaping either of them
    // on its own makes a pair of characters that were never in the answer and reads as a value
    // nobody sent. Only the escapes below `%80` stand for a character on their own.
    const readable = await everythingSearchableIn(Response.json({ note: 'caf%C3%A9' }))

    expect(readable).toContain('caf%C3%A9')
    expect(readable).not.toContain('Ã')
  })
})
