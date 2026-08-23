import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NotebookPage from '@/app/notebooks/[notebookId]/page'
import { getCurrentUserId } from '@/lib/auth/currentUser'
import { issueSession } from '@/lib/auth/session'
import {
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  getNotebooksOwnedBy,
  type Notebook,
} from '@/lib/notebooks/notebookStore'
import { importModuleOnDisk } from './projectFiles'
import {
  allRouteHandlers,
  methodsAnsweredOnDisk,
  queueConsumers,
  type RouteHandlers,
} from './routeHandlers'
import {
  HOW_EVERY_ROUTE_IS_DRIVEN,
  type DrivenRoute,
  type TheCallerOfARoute,
  type TheRecordsARouteAddresses,
} from './routeRequests'
import {
  createTestAccount,
  emailOfTestAccount,
  removeTestAccounts,
  TEST_ACCOUNT_PASSWORD,
} from './testAccounts'

/**
 * Every route that addresses a record somebody owns, taken from the one table that says how each
 * route the application has is driven.
 *
 * The test below drives each entry as one user against another user's ids and requires a `404`.
 * A route handler on disk that is in neither this list nor one of the two below fails the test,
 * so a route that reads an owned record cannot arrive without saying how to reach it.
 */
const OWNED_ROUTES = HOW_EVERY_ROUTE_IS_DRIVEN.filter(
  (route) => route.addresses === 'a record its caller owns',
)

/**
 * Authenticated routes that address no record: they answer about the caller's own data or
 * create some, so there is no id of another user's to drive them against. They are called as one
 * user instead, and what comes back may name nothing of the other user's.
 */
const COLLECTION_ROUTES = HOW_EVERY_ROUTE_IS_DRIVEN.filter(
  (route) => route.addresses === 'nothing but its caller',
)

/**
 * Routes that are not owner-scoped at all, and the reason each one is not. This mirrors the
 * table of routes that answer without a session, because a route with no owner to scope to is
 * the same route that has no session to scope by.
 */
const ROUTES_THAT_OWN_NOTHING = HOW_EVERY_ROUTE_IS_DRIVEN.filter(
  // Sign-in and sign-out act on a session rather than on anything a user owns.
  (route) => route.addresses === 'a session rather than a record',
).map((route) => route.path)

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@cross-tenant-test.invalid'

/** The 404 a page answers with, as `notFound()` raises it. */
const PAGE_NOT_FOUND = 'NEXT_HTTP_ERROR_FALLBACK;404'

vi.mock('@/lib/auth/currentUser', async (importOriginal) => ({
  // Only the page's way of asking who is signed in is stubbed, because a page reads the cookie
  // through a request scope no test has. A route handler is handed its request and so is driven
  // here with a real session cookie and the real reading of it.
  ...(await importOriginal<typeof import('@/lib/auth/currentUser')>()),
  getCurrentUserId: vi.fn(),
}))

const getCurrentUserIdStub = vi.mocked(getCurrentUserId)

/**
 * What is wrong with how a route answered a user reaching for a record that is not theirs, empty
 * when it answered as it should.
 *
 * The status is the whole point: `404` says the record is not there, which is all a user may
 * learn about another user's data. A `403` says it is there and is somebody else's, which is the
 * disclosure this exists to prevent - so "not 200" is not the check.
 */
async function complaintsAboutReachingAnotherUsersRecord(
  handlers: RouteHandlers,
  route: DrivenRoute,
  records: TheRecordsARouteAddresses,
  caller: TheCallerOfARoute,
): Promise<string[]> {
  const handle = handlers[route.method]

  if (typeof handle !== 'function') {
    return [`${route.method} ${route.path} is registered but the route exports no such method`]
  }

  const response: Response = await handle(route.requestBy(caller, records), {
    params: Promise.resolve(route.routeParametersFrom?.(records) ?? {}),
  })

  return response.status === 404
    ? []
    : [`${route.method} ${route.path} answered ${response.status} rather than 404`]
}

let signedIn = { id: '', caller: { session: '', email: '', password: '' } }
let anotherUser = { id: '', notebook: {} as Notebook }
let anotherUsersRecords: TheRecordsARouteAddresses = {
  notebookId: '',
  sourceId: '',
  textSourceId: '',
}

const accountFor = (name: string) => createTestAccount(name, testDomain)
const removeTestData = () => removeTestAccounts(testDomain)

beforeEach(async () => {
  await removeTestData()
  const id = await accountFor('one-user')
  signedIn = {
    id,
    caller: {
      session: await issueSession(id),
      email: emailOfTestAccount('one-user', testDomain),
      password: TEST_ACCOUNT_PASSWORD,
    },
  }
  getCurrentUserIdStub.mockResolvedValue(id)

  const anotherUserId = await accountFor('another-user')
  const theirNotebook = await createNotebookOwnedBy(anotherUserId, "another user's notebook")
  anotherUser = { id: anotherUserId, notebook: theirNotebook }

  // A PDF source of theirs, waiting for a file: the state every route in the upload handshake
  // acts on, so driving those routes against it asks the question they are here to answer.
  const theirSource = await createSourceInNotebookOwnedBy(anotherUserId, theirNotebook.id, {
    title: "another user's source.pdf",
    kind: 'PDF',
  })

  if (!theirSource.created) throw new Error('the other user could not be given a source')

  // And a pasted source of theirs, which is the only kind that has any text to be asked for:
  // driving that route against their PDF would be refused for having no text either way.
  const theirPastedSource = await createSourceInNotebookOwnedBy(anotherUserId, theirNotebook.id, {
    title: "another user's notes",
    kind: 'TEXT',
    textBody: 'Nothing of this may be read from over here.',
  })

  if (!theirPastedSource.created) throw new Error('the other user could not be given a source')

  anotherUsersRecords = {
    notebookId: theirNotebook.id,
    sourceId: theirSource.source.id,
    textSourceId: theirPastedSource.source.id,
  }
})

afterEach(async () => {
  vi.mocked(getCurrentUserId).mockReset()
  await removeTestData()
})

describe('the check that a route hides a record belonging to somebody else', () => {
  const drivenAgainst = (handlers: RouteHandlers) =>
    complaintsAboutReachingAnotherUsersRecord(
      handlers,
      {
        path: 'a route under test',
        method: 'GET',
        addresses: 'a record its caller owns',
        requestBy: () => new NextRequest('https://notebooklm.example/a-route-under-test'),
      },
      anotherUsersRecords,
      signedIn.caller,
    )

  it('complains about a route that hands the record over', async () => {
    const complaints = await drivenAgainst({
      GET: async () => Response.json({ title: "another user's notebook" }, { status: 200 }),
    })

    expect(complaints).toEqual(['GET a route under test answered 200 rather than 404'])
  })

  it('complains about a route that refuses the record rather than hiding it', async () => {
    // The case the status is asserted for: a 403 answers "it exists, and it is not yours",
    // which is the disclosure. A check for "not 200" would let this through.
    const complaints = await drivenAgainst({
      GET: async () => Response.json({ message: 'Forbidden.' }, { status: 403 }),
    })

    expect(complaints).toEqual(['GET a route under test answered 403 rather than 404'])
  })

  it('is satisfied by a route that answers that there is no such record', async () => {
    const complaints = await drivenAgainst({
      GET: async () => Response.json({ message: 'No such notebook.' }, { status: 404 }),
    })

    expect(complaints).toEqual([])
  })

  it('complains about a registry entry naming a method the route does not answer', async () => {
    const complaints = await drivenAgainst({})

    expect(complaints).toEqual([
      'GET a route under test is registered but the route exports no such method',
    ])
  })
})

describe('the registry the check is driven from', () => {
  it('was found on disk, without which every assertion over it holds vacuously', () => {
    expect(allRouteHandlers.length).toBeGreaterThan(0)
  })

  it('accounts for every method every route handler answers, not merely every route', async () => {
    const accountedFor = [...OWNED_ROUTES, ...COLLECTION_ROUTES].map(
      (route) => `${route.method} ${route.path}`,
    )
    // Exempt whatever they answer: a route with no owner to scope to has none on any method.
    const exempt = [...ROUTES_THAT_OWN_NOTHING, ...queueConsumers]

    const unaccountedFor = (await methodsAnsweredOnDisk())
      .filter(({ route }) => !exempt.includes(route))
      .map(({ method, route }) => `${method} ${route}`)
      .filter((answered) => !accountedFor.includes(answered))

    expect(unaccountedFor).toEqual([])
  })

  it('names only routes that exist, so a deleted one does not sit here proving nothing', () => {
    for (const route of [
      ...OWNED_ROUTES.map((entry) => entry.path),
      ...COLLECTION_ROUTES.map((entry) => entry.path),
      ...ROUTES_THAT_OWN_NOTHING,
    ]) {
      expect(allRouteHandlers).toContain(route)
    }
  })
})

describe('a user reaching for a record belonging to somebody else', () => {
  it('is told there is no such record on every route that addresses one', async () => {
    const complaints = await Promise.all(
      OWNED_ROUTES.map(async (route) =>
        complaintsAboutReachingAnotherUsersRecord(
          await importModuleOnDisk(route.path),
          route,
          anotherUsersRecords,
          signedIn.caller,
        ),
      ),
    )

    expect(complaints.flat()).toEqual([])
  })
})

describe('a route that addresses no record at all', () => {
  it('answers the user who called it with nothing belonging to anybody else', async () => {
    for (const route of COLLECTION_ROUTES) {
      const handlers = await importModuleOnDisk(route.path)
      const handle = handlers[route.method]
      const where = `${route.method} ${route.path}`

      if (typeof handle !== 'function') {
        throw new Error(`${where} is registered but the route exports no such method`)
      }

      const response = await handle(route.requestBy(signedIn.caller, anotherUsersRecords), {
        params: Promise.resolve({}),
      })
      const body = await response.text()

      // That it answered the caller at all is asserted first, because everything below holds
      // trivially of a route that refused: a body with nothing in it names nobody's notebook.
      expect(response.status, `${where} did not answer the user who called it`).toBeLessThan(400)
      expect(body, where).not.toContain(anotherUsersRecords.notebookId)
      expect(body, where).not.toContain("another user's notebook")
      // And it left the other user where it found them, which a body scan cannot see.
      expect(await getNotebooksOwnedBy(anotherUser.id), where).toEqual([
        // The two sources the setup gave them, and nothing this user's calls left behind.
        { id: anotherUser.notebook.id, title: anotherUser.notebook.title, sourceCount: 2 },
      ])
    }
  })
})

describe("a notebook page opened with somebody else's notebook id", () => {
  async function openNotebook(notebookId: string): Promise<string | undefined> {
    try {
      await NotebookPage({ params: Promise.resolve({ notebookId }) })
    } catch (error) {
      return (error as { digest?: string }).digest
    }

    return undefined
  }

  it('is not there, rather than refused, which would say whose it is', async () => {
    expect(await openNotebook(anotherUsersRecords.notebookId)).toBe(PAGE_NOT_FOUND)
  })

  it('is not there for an id no notebook carries either, which is the same answer', async () => {
    expect(await openNotebook('a notebook nobody has ever created')).toBe(PAGE_NOT_FOUND)
  })

  it('is there for the user who owns it, without which the two above prove nothing', async () => {
    const mine = await createNotebookOwnedBy(signedIn.id, 'a notebook of my own')

    expect(await openNotebook(mine.id)).toBeUndefined()
  })
})
