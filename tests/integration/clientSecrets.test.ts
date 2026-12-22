import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { filesUnder, importModuleOnDisk } from './projectFiles'
import {
  allRouteHandlers,
  everythingSearchableIn,
  methodsAnsweredBy,
  methodsAnsweredOnDisk,
  type RouteHandler,
  type RouteHandlers,
} from './routeHandlers'

/**
 * The credentials an operator enters, every one of which the deployment can hand back, so the
 * pipeline can check each value and not only its name.
 */
const CREDENTIALS_THE_OPERATOR_SETS = [
  'DATABASE_URL',
  'DIRECT_DATABASE_URL',
  'GEMINI_API_KEY',
  'BLOB_READ_WRITE_TOKEN',
  'SEED_USER_A_PASSWORD',
  'SEED_USER_B_PASSWORD',
]

/**
 * The two variables the Blob SDK names in code the browser runs. Its client-upload helper shares
 * a module with the calls that authenticate from the environment, so the browser bundle carries
 * the lookup - `readEnv('BLOB_READ_WRITE_TOKEN')` - on a branch a client upload never takes,
 * because it always holds a minted token instead.
 *
 * What ships is therefore the name and never the value: a browser's `process.env` holds nothing
 * to find, and nothing inlines one there, since only a `NEXT_PUBLIC_` variable is ever inlined
 * into client code and this file asserts separately that no such variable exists. The check that
 * matters for these two is the one over the value's own shape, below.
 */
const NAMED_BY_THE_BLOB_SDK = ['BLOB_READ_WRITE_TOKEN', 'VERCEL_OIDC_TOKEN']

/**
 * Every environment variable the browser must never see, including the ones the platform fills in
 * and the seeded addresses, which are not secret in themselves but have no business being read
 * from the server's environment by anything the browser runs.
 */
const CREDENTIAL_ENVIRONMENT_VARIABLES = [
  ...CREDENTIALS_THE_OPERATOR_SETS,
  'VERCEL_OIDC_TOKEN',
  'SEED_USER_A_EMAIL',
  'SEED_USER_B_EMAIL',
]

/**
 * The same list, less the two names above, which is as much of it as the build output can be
 * searched for by name. Everything else this file checks searches the whole of it: a response and
 * a module of this application's own carry a Blob token for no reason a dependency can excuse.
 */
const NAMES_THE_BUNDLE_CAN_BE_SEARCHED_FOR = CREDENTIAL_ENVIRONMENT_VARIABLES.filter(
  (variable) => !NAMED_BY_THE_BLOB_SDK.includes(variable),
)

/** What a Blob read-write token is, whatever store it was issued for. */
const A_BLOB_READ_WRITE_TOKEN = /vercel_blob_rw_[A-Za-z0-9_-]{8,}/

/** What an OIDC token is: a signed JWT, whoever the platform issued it to. */
const AN_OIDC_TOKEN = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/

/** What the deploy uploads, and the environment the build was handed beside it. */
const DEPLOYMENT_OUTPUT = '.vercel/output/static'
const DEPLOYMENT_ENVIRONMENT = '.vercel/.env.production.local'

/**
 * The credentials the pipeline holds a copy of, and can therefore check the bundle against by
 * value rather than only by name. Production credentials are `sensitive` in Vercel -- write-only,
 * unreadable even to the pipeline -- so this is deliberately short: only what the workflow already
 * needs for another reason, rather than a second copy of every secret living in a second place.
 *
 * They come from the environment rather than from the file `vercel pull` writes, which is the
 * trap this avoids: that file lists every variable, but a sensitive one arrives as the literal
 * `[SENSITIVE]`. Grepping the bundle for that would pass every time and prove nothing.
 *
 * Be clear about how much this proves on its own: in the pipeline the value points at the service
 * container on the runner's loopback address, which no bundle has any reason to carry.
 * It keeps the machinery exercised and would catch this variable being inlined. The guarantee
 * that no *production* credential reached the artefact is the next test, which does not depend
 * on grepping for anything.
 */
const CREDENTIALS_THE_PIPELINE_HOLDS = ['DIRECT_DATABASE_URL']

/**
 * Everything the production build can put in front of a browser: the deployment output above, the
 * Next.js build it is assembled from, and the prerendered markup and RSC payloads, which reach the
 * browser even though they sit among server bundles that may read these variables legitimately.
 * This reads whatever the build already produced and never builds anything itself, so what it
 * inspects is what ships.
 */
const BROWSER_FACING_OUTPUT = [
  { root: DEPLOYMENT_OUTPUT },
  { root: '.next/static' },
  { root: '.next/server/app', extensions: ['.html', '.rsc'] },
]

/**
 * Outside the pipeline a plain `next build` produces every root but the deployment output, and
 * running this file against that build is still worth doing. Inside it, that excuse does not hold:
 * the deployment output is the artefact that ships and the only place the real values exist.
 */
const runningInPipeline = process.env.DEPLOY_PIPELINE === 'true'

/** A short value would match everywhere and prove nothing; a real credential is never short. */
const SHORTEST_CHECKABLE_CREDENTIAL = 12

function checkableCredentials(): { variable: string; value: string }[] {
  return CREDENTIALS_THE_PIPELINE_HOLDS.map((variable) => ({
    variable,
    // The build output is read as latin1, so the needle has to be its bytes, not its characters.
    value: Buffer.from(process.env[variable] ?? '', 'utf8').toString('latin1'),
  })).filter(({ value }) => value.length >= SHORTEST_CHECKABLE_CREDENTIAL)
}

/**
 * What a build produced under a root, and nothing at all where it produced no root. Only the
 * output is read this forgivingly: a local `next build` writes some of these roots and not
 * others, and which ones shipped is asserted below rather than assumed here.
 */
const outputUnder = (root: string, extensions?: string[]) =>
  existsSync(root) ? filesUnder(root, extensions) : []

function filesContaining(files: string[], needle: string): string[] {
  // latin1 decodes any byte sequence, so nothing is skipped for being unreadable as text.
  return files.filter((file) => readFileSync(file, 'latin1').includes(needle))
}

describe('the production build output', () => {
  const scanned = BROWSER_FACING_OUTPUT.map(({ root, extensions }) => ({
    root,
    files: outputUnder(root, extensions),
  }))
  const files = scanned.flatMap(({ files }) => files)

  it('was found, because a run that inspects nothing proves nothing', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it.skipIf(!runningInPipeline)('was read in full, every root included', () => {
    expect(scanned.filter(({ files }) => files.length === 0).map(({ root }) => root)).toEqual([])
  })

  it.each(NAMES_THE_BUNDLE_CAN_BE_SEARCHED_FOR)('does not name %s', (variable) => {
    expect(filesContaining(files, variable)).toEqual([])
  })

  it('still names something, so filtering the list above has not emptied it', () => {
    expect(NAMES_THE_BUNDLE_CAN_BE_SEARCHED_FOR.length).toBeGreaterThan(0)
  })

  // The names the list above no longer carries, checked by what they stand for instead.
  it('carries no Blob read-write token, whatever names the Blob SDK mentions', () => {
    expect(files.filter((file) => A_BLOB_READ_WRITE_TOKEN.test(readFileSync(file, 'latin1')))).toEqual([])
  })

  it('carries no OIDC token either, which is the other name the list no longer holds', () => {
    expect(files.filter((file) => AN_OIDC_TOKEN.test(readFileSync(file, 'latin1')))).toEqual([])
  })

  it('would be caught carrying either, without which the two searches above prove nothing', () => {
    expect(A_BLOB_READ_WRITE_TOKEN.test('vercel_blob_rw_A1b2C3d4E5f6_gHiJkLmNoPqRsTuV')).toBe(true)
    expect(
      AN_OIDC_TOKEN.test(
        'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJvd25lci9wcm9qZWN0In0.c2lnbmF0dXJlLWhlcmU',
      ),
    ).toBe(true)
  })

  it.skipIf(!runningInPipeline)('was handed no credential value it could inline', () => {
    // The strongest form of this property is not "no credential was found in the output" but
    // "no credential was ever available to put there". Every production credential is stored
    // write-only, so the build is handed the literal `[SENSITIVE]` in place of each value --
    // shorter than anything checkable, hence the same threshold. A real value here means the
    // write-only storage was undone, which is one dashboard click and no other symptom.
    const handedToTheBuild = parseEnv(readFileSync(DEPLOYMENT_ENVIRONMENT, 'utf8'))

    expect(
      CREDENTIALS_THE_OPERATOR_SETS.filter(
        (variable) => (handedToTheBuild[variable] ?? '').length >= SHORTEST_CHECKABLE_CREDENTIAL,
      ),
    ).toEqual([])
  })

  it.skipIf(!runningInPipeline)('checked the bundle against the values it did hold', () => {
    const checkable = checkableCredentials().map(({ variable }) => variable)

    expect(CREDENTIALS_THE_PIPELINE_HOLDS.filter((v) => !checkable.includes(v))).toEqual([])
  })

  // The failure names the variable and the files, never the value.
  describe.each(checkableCredentials())('the deployed value of $variable', ({ value }) => {
    it('does not appear anywhere the browser can read it', () => {
      expect(filesContaining(files, value)).toEqual([])
    })
  })
})

/**
 * A value nothing but a leak could produce, planted where a credential's own value would be, so
 * what a route hands back can be searched for it without any real credential being needed - or
 * being at risk of appearing in a failure message.
 */
const plantedInPlaceOf = (variable: string) => `planted-value-of-${variable}`

/**
 * What every method of a route answered, and which credentials that answer carried - empty where
 * it carried none. What was driven is reported alongside what was found, because a drive that
 * reached nothing would otherwise report exactly what a clean one does.
 */
async function whatEachMethodAnswered(
  handlers: RouteHandlers,
  route: string,
): Promise<{ driven: string; carried: string[] }[]> {
  const answers = []

  for (const method of methodsAnsweredBy(handlers)) {
    const handle = handlers[method] as RouteHandler
    // The dynamic segments the framework would supply, empty because a stranger knows none of
    // them: what is being read is the answer, and a refusal is as much an answer as a result.
    const answered = await handle(
      new NextRequest(`https://notebooklm.example/${route}`, { method }),
      { params: Promise.resolve({}) },
    )
    const readable = await everythingSearchableIn(answered)

    answers.push({
      driven: `${method} ${route}`,
      carried: CREDENTIAL_ENVIRONMENT_VARIABLES.filter((variable) =>
        readable.includes(plantedInPlaceOf(variable)),
      ),
    })
  }

  return answers
}

describe('the check that a route answers with no credential', () => {
  it('catches a route that hands one back in a body, and one that hands it back in a header', async () => {
    const routeThatAnswersWithOne: RouteHandlers = {
      GET: async () => Response.json({ apiKey: plantedInPlaceOf('GEMINI_API_KEY') }),
      POST: async () =>
        new Response(null, { headers: { 'x-debug': plantedInPlaceOf('DATABASE_URL') } }),
    }

    await expect(
      whatEachMethodAnswered(routeThatAnswersWithOne, 'a route that answers with one'),
    ).resolves.toEqual([
      { driven: 'GET a route that answers with one', carried: ['GEMINI_API_KEY'] },
      { driven: 'POST a route that answers with one', carried: ['DATABASE_URL'] },
    ])
  })

  it('is satisfied by a route that hands back neither', async () => {
    const routeThatAnswersWithNone: RouteHandlers = {
      GET: async () => Response.json({ message: 'Sign in first.' }, { status: 401 }),
    }

    await expect(
      whatEachMethodAnswered(routeThatAnswersWithNone, 'a route that answers with none'),
    ).resolves.toEqual([{ driven: 'GET a route that answers with none', carried: [] }])
  })
})

/**
 * What every route on disk answers a caller carrying no session, read for a credential planted in
 * place of each real one.
 *
 * A stranger is as far as a drive gets: what these answers are is a refusal, and a leak past a
 * sign-in, a rate limit or an owner check is answered to nobody a test can be here. That half is
 * what the search below covers, which needs no path to be taken to read what a module can reach.
 */
describe('what a route answers', () => {
  let drive: Awaited<ReturnType<typeof driveEveryRoute>>

  // One drive, read three ways: the answers, what was planted before them, and what was driven.
  beforeAll(async () => {
    drive = await driveEveryRoute()
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('carries no credential, on every route and every method there is', () => {
    const { answers } = drive

    const carried = answers.flatMap(({ driven, carried }) =>
      carried.map((variable) => `${driven} answered with ${variable}`),
    )

    expect(carried).toEqual([])
  })

  it('was driven with a credential planted in place of every real one', () => {
    const { planted } = drive

    expect(planted).toEqual(CREDENTIAL_ENVIRONMENT_VARIABLES.map(plantedInPlaceOf))
  })

  it('was driven on every method of every route on disk, the queue consumer included', () => {
    const { answers, methods } = drive
    const driven = answers.map(({ driven }) => driven)

    expect(driven.toSorted()).toEqual(
      methods.map(({ method, route }) => `${method} ${route}`).toSorted(),
    )
    expect([...new Set(driven.map((one) => one.split(' ')[1]))].toSorted()).toEqual(
      allRouteHandlers.toSorted(),
    )
  })
})

/** Every route on disk, driven method by method with a credential planted in the environment. */
async function driveEveryRoute() {
  // Every handler is imported before anything is planted, because an import is cached and a
  // second one would not re-read the environment anyway. What that leaves uncovered is a module
  // that reads a credential as it loads and hands back what it read: it would hand back the real
  // value, which no plant matches, and the search below is what covers that instead.
  const methods = await methodsAnsweredOnDisk()

  for (const variable of CREDENTIAL_ENVIRONMENT_VARIABLES) {
    vi.stubEnv(variable, plantedInPlaceOf(variable))
  }

  const planted = CREDENTIAL_ENVIRONMENT_VARIABLES.map((variable) => process.env[variable])

  const answers = await Promise.all(
    [...new Set(methods.map(({ route }) => route))].map(async (route) =>
      whatEachMethodAnswered(await importModuleOnDisk(route), route),
    ),
  )

  return { methods, planted, answers: answers.flat() }
}
