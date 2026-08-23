import { describe, expect, it } from 'vitest'
import { HOW_EVERY_ROUTE_IS_DRIVEN, howTheseRoutesAreDriven } from './routeRequests'

/** One entry of the table, whichever it happens to be: what is under test is the matching. */
const [aKnownRoute] = HOW_EVERY_ROUTE_IS_DRIVEN

describe('matching what the application answers to how each of it is driven', () => {
  it('hands back the entry for a method the table knows', () => {
    const driven = howTheseRoutesAreDriven([
      { method: aKnownRoute.method, route: aKnownRoute.path },
    ])

    expect(driven).toEqual([aKnownRoute])
  })

  it('refuses a route the table does not know rather than passing over it', () => {
    expect(() =>
      howTheseRoutesAreDriven([{ method: 'GET', route: 'app/api/a-route-nobody-wrote-down/route.ts' }]),
    ).toThrow('GET app/api/a-route-nobody-wrote-down/route.ts')
  })

  it('refuses a method the table does not know of a route it does', () => {
    // A route gains a method by being edited rather than by being created, so matching the path
    // alone would let the second one through unexamined.
    expect(() => howTheseRoutesAreDriven([{ method: 'PUT', route: aKnownRoute.path }])).toThrow(
      `PUT ${aKnownRoute.path}`,
    )
  })

  it('names every one it does not know, not only the first', () => {
    expect(() =>
      howTheseRoutesAreDriven([
        { method: 'GET', route: 'app/first/route.ts' },
        { method: 'GET', route: 'app/second/route.ts' },
      ]),
    ).toThrow('GET app/first/route.ts, GET app/second/route.ts')
  })
})
