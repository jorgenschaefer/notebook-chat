import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import vercelConfiguration from '@/vercel.json'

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
  // Deliberately unauthenticated and temporary, publishing a payload nobody can influence. It
  // goes away with this entry once a topic carrying real work exists.
  'app/api/smoke/publish/route.ts',
]

/**
 * Queue consumers, which have no unauthenticated case to answer: a `queue/v2beta` trigger makes
 * the function unreachable from the internet and invokable only by the queue infrastructure.
 * Read from the deployment configuration rather than listed, so the exemption follows the
 * consumers as they change.
 */
const queueConsumers = Object.entries(vercelConfiguration.functions ?? {})
  .filter(([, settings]) => 'experimentalTriggers' in settings)
  .map(([path]) => path)

/** Every extension the framework will treat as a route handler, not only the one in use today. */
const ROUTE_HANDLER_FILES = /^route\.(ts|tsx|js|jsx|mts|mjs)$/

/** Every route handler in the application, found on disk rather than listed. */
function routeHandlers(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)

    if (entry.isDirectory()) return routeHandlers(path)

    return ROUTE_HANDLER_FILES.test(entry.name) ? [relative(process.cwd(), path)] : []
  })
}

const allRouteHandlers = routeHandlers('app/api')
const routesThatMustRefuseAStranger = allRouteHandlers.filter(
  (route) =>
    !ROUTES_THAT_ANSWER_WITHOUT_A_SESSION.includes(route) && !queueConsumers.includes(route),
)

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

type RouteHandlers = Record<string, unknown>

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
    const handle = handlers[method] as (request: NextRequest) => Promise<Response>
    const response = await handle(new NextRequest(`https://notebooklm.example/${route}`, { method }))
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
  // Every route in the application is exempt today - the first route that must refuse a stranger
  // arrives with the notebook list - so without this the check itself would go unexercised until
  // then, and a mistake in it would surface as a route that quietly passed.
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
        complaintsAboutAnsweringAStranger(
          await import(/* @vite-ignore */ pathToFileURL(join(process.cwd(), route)).href),
          route,
        ),
      ),
    )

    expect(complaints.flat()).toEqual([])
  })
})
