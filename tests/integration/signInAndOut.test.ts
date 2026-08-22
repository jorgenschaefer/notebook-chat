import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as signInRoute } from '@/app/api/auth/sign-in/route'
import { POST as signOutRoute } from '@/app/api/auth/sign-out/route'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { FAILED_SIGN_INS_PER_CLIENT_ADDRESS, FAILED_SIGN_INS_PER_EMAIL } from '@/lib/auth/signIn'
import { hashSessionToken } from '@/lib/auth/sessionToken'
import { prisma } from '@/lib/db/prismaClient'
import { getUserByEmail } from '@/lib/users/userStore'
import { runSeed } from './seedScript'
import { TEST_ACCOUNT_PASSWORD, createTestAccount, removeTestAccounts } from './testAccounts'

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@sign-in-test.invalid'
const email = `reviewer${testDomain}`
const password = TEST_ACCOUNT_PASSWORD

/** The sessions of the account under test, which is the only account these tests may reason about. */
async function sessionsOfTestAccount(): Promise<number> {
  return prisma.session.count({ where: { user: { email: { endsWith: testDomain } } } })
}

/**
 * Strings submitted in place of the account's email address: `%` is no address at all, which is
 * the point of it - what arrives in the field is whatever the caller chose to send.
 */
const resemblancesOfTheAccount = [
  `%${testDomain}`,
  `reviewe_${testDomain}`,
  '%',
  email.toUpperCase(),
]

/** The block reserved for documentation, so no test can reach an address that is anyone's. */
const clientAddressBlock = '198.51.100.'

/** A fresh address per test, so one test's failed attempts never count against another's. */
let clientAddress = ''
let attemptNumber = 0

function nextAddress(): string {
  attemptNumber += 1

  return `${clientAddressBlock}${attemptNumber}`
}

function attemptSignIn(
  credentials: { email: string; password: string },
  address = clientAddress,
): Promise<Response> {
  return signInRoute(
    new NextRequest('https://notebooklm.example/api/auth/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address },
      body: JSON.stringify(credentials),
    }),
  )
}

function sessionTokenIn(response: Response): string {
  const cookie = response.headers.get('set-cookie') ?? ''
  const token = /(?:^|[;,\s])session=([^;]*)/.exec(cookie)?.[1]

  if (!token) throw new Error(`no session cookie in: ${cookie}`)

  return decodeURIComponent(token)
}

/** A request as the browser would send it back, carrying the cookie it was given. */
function requestCarrying(token: string): NextRequest {
  return new NextRequest('https://notebooklm.example/api/notebooks', {
    headers: { cookie: `session=${encodeURIComponent(token)}` },
  })
}

/**
 * Sign-in counters keyed by a string of the shape this file submits, whatever window they are in.
 *
 * Picked out by their subjects, where the cleanup below picks its rows by their scope: a check
 * written the same way as the deletion could only find that the deletion deleted what it was
 * told to. Rows of another scope are left out because they are not this file's to clear away,
 * and a check that failed on one would fail on it for ever.
 */
async function countersThisFileCouldHaveLeft(): Promise<number> {
  return prisma.rateLimitCounter.count({
    where: {
      scope: { startsWith: 'failedSignIns' },
      OR: [
        { subject: { contains: testDomain, mode: 'insensitive' } },
        { subject: { startsWith: clientAddressBlock } },
        { subject: { in: resemblancesOfTheAccount } },
      ],
    },
  })
}

async function removeTestData(): Promise<void> {
  await removeTestAccounts(testDomain)
  await forgetEveryCountedSignIn()
}

/**
 * By the scopes rather than by the subjects counted in them: a subject is whatever string was
 * submitted, so anything narrower has to be kept in step with every string the tests send, and
 * what it misses is counted against the next run of this file.
 */
async function forgetEveryCountedSignIn(): Promise<void> {
  await prisma.rateLimitCounter.deleteMany({
    where: {
      scope: { in: [FAILED_SIGN_INS_PER_EMAIL.scope, FAILED_SIGN_INS_PER_CLIENT_ADDRESS.scope] },
    },
  })
}

beforeEach(async () => {
  clientAddress = nextAddress()
  await removeTestData()
  await createTestAccount('reviewer', testDomain)
})

afterEach(removeTestData)

describe('signing in with valid credentials', () => {
  it('answers with a session cookie the browser can only send back over TLS', async () => {
    const response = await attemptSignIn({ email, password })

    expect(response.status).toBe(204)
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=lax')
  })

  it('leaves the token in the database as a hash, so a database read discloses no session', async () => {
    const token = sessionTokenIn(await attemptSignIn({ email, password }))

    const [stored] = await prisma.$queryRaw<Record<string, unknown>[]>`
      select * from "Session" where "tokenHash" = ${hashSessionToken(token)}
    `
    expect(stored).toBeDefined()
    expect(Object.values(stored).map(String)).not.toContain(token)
  })

  it('is the account the credentials name, and that account alone', async () => {
    const token = sessionTokenIn(await attemptSignIn({ email, password }))

    const account = await getUserByEmail(email)
    expect(await getCurrentUserIdForRequest(requestCarrying(token))).toBe(account?.id)
  })

  it('expires seven days after it was issued', async () => {
    const issuedAt = Date.now()
    const token = sessionTokenIn(await attemptSignIn({ email, password }))

    const session = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(token) },
    })
    // Against the clock this test and the application share. The row's own `createdAt` comes
    // from the database's clock, and comparing the two would fail on nothing worse than skew.
    const sevenDays = 7 * 24 * 60 * 60 * 1000
    expect(session.expiresAt.getTime()).toBeGreaterThanOrEqual(issuedAt + sevenDays)
    expect(session.expiresAt.getTime()).toBeLessThan(Date.now() + sevenDays)
  })
})

describe('an email that is not the one an account holds', () => {
  it('reaches no account by resembling one, whatever the password submitted with it', async () => {
    // The address is matched, not pattern-matched: were it ever compared with `like` or `ilike`,
    // these would each reach the account above without anyone having had to know its address.
    for (const resemblance of resemblancesOfTheAccount) {
      expect((await attemptSignIn({ email: resemblance, password })).status, resemblance).toBe(401)
    }
  })
})

describe('a sign-in that cannot be granted', () => {
  it('refuses an unknown email and a wrong password in exactly the same words', async () => {
    const unknownEmail = await attemptSignIn({ email: `nobody${testDomain}`, password })
    const wrongPassword = await attemptSignIn({ email, password: 'not the password' })

    expect(unknownEmail.status).toBe(401)
    expect(wrongPassword.status).toBe(unknownEmail.status)
    expect(await wrongPassword.json()).toEqual(await unknownEmail.json())
    expect(wrongPassword.headers.get('set-cookie')).toBeNull()
    expect(unknownEmail.headers.get('set-cookie')).toBeNull()
  })

  it('opens no session for either', async () => {
    await attemptSignIn({ email: `nobody${testDomain}`, password })
    await attemptSignIn({ email, password: 'not the password' })

    expect(await sessionsOfTestAccount()).toBe(0)
  })
})

describe('signing out', () => {
  async function signOutCarrying(token: string): Promise<Response> {
    return signOutRoute(
      new NextRequest('https://notebooklm.example/api/auth/sign-out', {
        method: 'POST',
        headers: { cookie: `session=${encodeURIComponent(token)}` },
      }),
    )
  }

  it('deletes the session row, empties the cookie, and refuses the token if it comes back', async () => {
    const token = sessionTokenIn(await attemptSignIn({ email, password }))

    const response = await signOutCarrying(token)

    expect(response.status).toBe(204)
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0')
    expect(await sessionsOfTestAccount()).toBe(0)
    expect(await getCurrentUserIdForRequest(requestCarrying(token))).toBeNull()
  })

  it('is as final the second time as the first, and with a token no session carries at all', async () => {
    const token = sessionTokenIn(await attemptSignIn({ email, password }))
    await signOutCarrying(token)

    // Reachable without anyone doing anything strange: re-seeding an account deletes its
    // sessions, so the browser still holding that cookie signs out against a row already gone.
    expect((await signOutCarrying(token)).status).toBe(204)
    expect((await signOutCarrying('a token that was never issued')).status).toBe(204)
  })

  it('leaves other sessions of the same account signed in', async () => {
    const onOneBrowser = sessionTokenIn(await attemptSignIn({ email, password }))
    const onAnother = sessionTokenIn(await attemptSignIn({ email, password }))

    await signOutCarrying(onOneBrowser)

    expect(await getCurrentUserIdForRequest(requestCarrying(onAnother))).not.toBeNull()
  })
})

describe('a session older than seven days', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is refused however it is presented, without anyone having to sign out', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.now() - 8 * 24 * 60 * 60 * 1000))
    const token = sessionTokenIn(await attemptSignIn({ email, password }))
    vi.useRealTimers()

    expect(await getCurrentUserIdForRequest(requestCarrying(token))).toBeNull()
    // Still on the row, and still useless: expiry is a property of the session, not a deletion.
    expect(await sessionsOfTestAccount()).toBe(1)
  })
})

describe('too many failed sign-ins for one email', () => {
  const limit = 10

  /** The response to the last of `times` attempts, all of them with the wrong password. */
  async function failRepeatedly(against: string, times: number): Promise<Response> {
    let lastResponse: Response | undefined

    for (let attempt = 0; attempt < times; attempt += 1) {
      lastResponse = await attemptSignIn({ email: against, password: 'not the password' })
    }

    if (!lastResponse) throw new Error('no attempt was made')

    return lastResponse
  }

  it('are refused with a wait, said in a header and in the body', async () => {
    await failRepeatedly(email, limit)

    const response = await attemptSignIn({ email, password: 'not the password' })

    expect(response.status).toBe(429)
    expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0)
    const body = await response.json()
    expect(Date.parse(body.resetsAt)).toBeGreaterThan(Date.now())
    expect(body.message).toContain('Try again after')
  })

  it('refuse the right password too, so the limit is not merely a slower way in', async () => {
    await failRepeatedly(email, limit)

    expect((await attemptSignIn({ email, password })).status).toBe(429)
    expect(await sessionsOfTestAccount()).toBe(0)
  })

  it('are counted for an email with no account exactly as for one with an account', async () => {
    const withoutAccount = await failRepeatedly(`nobody${testDomain}`, limit + 1)
    // From a fresh address, so that what refuses the second email is its own count and not the
    // address limit the first email's attempts have been filling up.
    clientAddress = nextAddress()
    const withAccount = await failRepeatedly(email, limit + 1)

    expect(withoutAccount.status).toBe(429)
    expect(withAccount.status).toBe(withoutAccount.status)
    expect(await withAccount.json()).toEqual(await withoutAccount.json())
  })

  it('leave another email free to sign in, since the count belongs to the email tried', async () => {
    await failRepeatedly(`nobody${testDomain}`, limit + 1)

    expect((await attemptSignIn({ email, password })).status).toBe(204)
  })
})

describe('failed sign-ins arriving all at once', () => {
  it('are bounded by the same limit as one at a time, rather than all getting through together', async () => {
    const wrongPassword = { email, password: 'not the password' }

    const responses = await Promise.all(
      Array.from({ length: 30 }, () => attemptSignIn(wrongPassword)),
    )

    // Ten guesses are answered, the rest are refused as rate-limited: a limit a caller can step
    // around by sending its guesses together is not a limit.
    // At most ten: which of the two limits refuses a given request depends on the order the
    // database counted them in, and neither ordering may let more than ten guesses through.
    const guessesAnswered = responses.filter((response) => response.status === 401)
    expect(guessesAnswered.length).toBeGreaterThan(0)
    expect(guessesAnswered.length).toBeLessThanOrEqual(10)
    expect(responses.filter((response) => response.status === 429)).toHaveLength(
      responses.length - guessesAnswered.length,
    )
  })
})

describe('too many failed sign-ins from one address', () => {
  it('are refused even for an email that has hardly been tried', async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await attemptSignIn({ email: `guess-${attempt}${testDomain}`, password: 'wrong' })
    }

    const response = await attemptSignIn({ email, password })

    expect(response.status).toBe(429)
    expect(await sessionsOfTestAccount()).toBe(0)
  })

  it('leave a caller at another address alone', async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await attemptSignIn({ email: `guess-${attempt}${testDomain}`, password: 'wrong' })
    }

    expect((await attemptSignIn({ email, password }, nextAddress())).status).toBe(204)
  })
})

describe('the accounts the seed script creates', () => {
  const seeded = [
    { email: `seeded-a${testDomain}`, password: 'a seeded password' },
    { email: `seeded-b${testDomain}`, password: 'another seeded password' },
  ]

  it('can both sign in with the credentials the deployer put in the environment', async () => {
    const run = await runSeed({
      SEED_USER_A_EMAIL: seeded[0].email,
      SEED_USER_A_PASSWORD: seeded[0].password,
      SEED_USER_B_EMAIL: seeded[1].email,
      SEED_USER_B_PASSWORD: seeded[1].password,
    })

    expect(run.exitCode, run.output).toBe(0)
    // Both of them: the seed exists so that a reviewer can sign in as one account and see that
    // the other's work is out of reach, which needs two accounts that actually open.
    for (const account of seeded) {
      expect((await attemptSignIn(account)).status, account.email).toBe(204)
    }
  })
})

describe('the rate-limit counters this file fills up', () => {
  it('are all cleared away again, including those keyed by a string that is no address at all', async () => {
    for (const resemblance of resemblancesOfTheAccount) {
      await attemptSignIn({ email: resemblance, password })
    }
    expect(await countersThisFileCouldHaveLeft()).toBeGreaterThan(0)

    await removeTestData()

    // A counter left behind counts the next run of this file as a continuation of this one, and
    // the eleventh run inside one window is answered 429 where the test above expects 401.
    expect(await countersThisFileCouldHaveLeft()).toBe(0)
  })

  it('are cleared even when it was an earlier run that filled them, since a run can be interrupted', async () => {
    // A subject no test here submits: one that any of them does would be cleared away as this
    // run's own, and the counters an interrupted run leaves are exactly the ones nobody recorded.
    await prisma.rateLimitCounter.create({
      data: {
        scope: FAILED_SIGN_INS_PER_EMAIL.scope,
        subject: `an-interrupted-run${testDomain}`,
        windowStart: new Date('2026-03-01T12:00:00.000Z'),
        attempts: 1,
      },
    })

    await removeTestData()

    expect(await countersThisFileCouldHaveLeft()).toBe(0)
  })
})
