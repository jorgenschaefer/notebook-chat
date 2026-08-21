import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import { filesUnder, isGenerated, isTest } from './projectFiles'
import { allRouteHandlers, importRouteHandlers, queueConsumers } from './routeHandlers'

/**
 * The routes that answer a request carrying no session, and the reason each one may.
 *
 * Adding an entry here is a security decision, not housekeeping: it takes a route out of the
 * table that proves every other route refuses an unauthenticated caller.
 */
const ROUTES_THAT_ANSWER_WITHOUT_A_SESSION = [
  // Sign-in is where a session comes from, and sign-out has nothing to protect: it revokes
  // whatever token it was handed, and being handed none is an outcome it already accepts.
  'app/api/auth/sign-in/route.ts',
  'app/api/auth/sign-out/route.ts',
]

const routesThatMustRefuseAStranger = allRouteHandlers.filter(
  (route) =>
    !ROUTES_THAT_ANSWER_WITHOUT_A_SESSION.includes(route) && !queueConsumers.includes(route),
)

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

type RouteHandlers = Record<string, unknown>

type RouteHandler = (
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>

/**
 * What is wrong with how a route answered a request carrying no session, one complaint per
 * method that answered badly - empty when every method refused as it should.
 *
 * A stranger may learn that they are not signed in and nothing else: not whether the record they
 * named exists, and not whose it is.
 */
async function complaintsAboutAnsweringAStranger(
  handlers: RouteHandlers,
  route: string,
): Promise<string[]> {
  const complaints: string[] = []

  for (const method of HTTP_METHODS.filter((name) => typeof handlers[name] === 'function')) {
    const handle = handlers[method] as RouteHandler
    // Handed the dynamic segments the framework would supply, empty because none of them are
    // known to a stranger: a route that reads them before refusing has already read too far.
    const response = await handle(
      new NextRequest(`https://notebooklm.example/${route}`, { method }),
      { params: Promise.resolve({}) },
    )
    const body = await response.text()

    if (response.status !== 401) {
      complaints.push(`${method} ${route} answered ${response.status} rather than 401`)
    }

    if (/not found|does not exist|forbidden/i.test(body)) {
      complaints.push(`${method} ${route} disclosed whether the record it was asked for exists`)
    }
  }

  return complaints
}

describe('the check that a route refuses a stranger', () => {
  // The exempt table is what would hollow this out: were every route in it, the check below
  // would pass over an empty list and a mistake in it would surface as a route that quietly
  // passed. Driving it against a route that answers anyone keeps it honest whatever the table
  // holds.
  it('complains about a route that answers one, so an exempt table does not leave it unproven', async () => {
    const routeThatAnswersAnyone: RouteHandlers = {
      GET: async () => Response.json({ title: 'a notebook that was not found' }, { status: 200 }),
    }

    await expect(
      complaintsAboutAnsweringAStranger(routeThatAnswersAnyone, 'a route that answers anyone'),
    ).resolves.toEqual([
      'GET a route that answers anyone answered 200 rather than 401',
      'GET a route that answers anyone disclosed whether the record it was asked for exists',
    ])
  })

  it('is satisfied by a route that refuses one', async () => {
    const routeThatRefusesAStranger: RouteHandlers = {
      GET: async () => Response.json({ message: 'Sign in first.' }, { status: 401 }),
    }

    await expect(
      complaintsAboutAnsweringAStranger(routeThatRefusesAStranger, 'a route that refuses'),
    ).resolves.toEqual([])
  })
})

describe('the route table', () => {
  it('was found on disk, without which every assertion over it holds vacuously', () => {
    expect(allRouteHandlers.length).toBeGreaterThan(0)
  })

  it('still contains every route exempted from answering a stranger', () => {
    for (const exemption of [...ROUTES_THAT_ANSWER_WITHOUT_A_SESSION, ...queueConsumers]) {
      expect(allRouteHandlers).toContain(exemption)
    }
  })

  it('refuses a request carrying no session on every route that is not exempt', async () => {
    const complaints = await Promise.all(
      routesThatMustRefuseAStranger.map(async (route) =>
        complaintsAboutAnsweringAStranger(await importRouteHandlers(route), route),
      ),
    )

    expect(complaints.flat()).toEqual([])
  })
})
