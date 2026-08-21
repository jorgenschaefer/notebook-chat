import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { extname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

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
].filter((variable) => !NAMED_BY_THE_BLOB_SDK.includes(variable))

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
 * Be clear about how much this proves on its own: in the pipeline the value is the throwaway
 * database branch, which is created after the bundle is built and therefore cannot be inside it.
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

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css']

/**
 * Outside the pipeline a plain `next build` produces every root but the deployment output, and
 * running this file against that build is still worth doing. Inside it, that excuse does not hold:
 * the deployment output is the artefact that ships and the only place the real values exist.
 */
const runningInPipeline = process.env.CI === 'true'

function filesUnder(root: string, extensions?: string[]): string[] {
  if (!existsSync(root)) return []

  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !extensions || extensions.includes(extname(file)))
}

/** A short value would match everywhere and prove nothing; a real credential is never short. */
const SHORTEST_CHECKABLE_CREDENTIAL = 12

function checkableCredentials(): { variable: string; value: string }[] {
  return CREDENTIALS_THE_PIPELINE_HOLDS.map((variable) => ({
    variable,
    // The build output is read as latin1, so the needle has to be its bytes, not its characters.
    value: Buffer.from(process.env[variable] ?? '', 'utf8').toString('latin1'),
  })).filter(({ value }) => value.length >= SHORTEST_CHECKABLE_CREDENTIAL)
}

/** The repository's own files, which is what `.gitignore` already describes. */
function repositorySourceFiles(): string[] {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => SOURCE_EXTENSIONS.includes(extname(file)))
}

function filesContaining(files: string[], needle: string): string[] {
  // latin1 decodes any byte sequence, so nothing is skipped for being unreadable as text.
  return files.filter((file) => readFileSync(file, 'latin1').includes(needle))
}

describe('the production build output', () => {
  const scanned = BROWSER_FACING_OUTPUT.map(({ root, extensions }) => ({
    root,
    files: filesUnder(root, extensions),
  }))
  const files = scanned.flatMap(({ files }) => files)

  it('was found, because a run that inspects nothing proves nothing', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it.skipIf(!runningInPipeline)('was read in full, every root included', () => {
    expect(scanned.filter(({ files }) => files.length === 0).map(({ root }) => root)).toEqual([])
  })

  it.each(CREDENTIAL_ENVIRONMENT_VARIABLES)('does not name %s', (variable) => {
    expect(filesContaining(files, variable)).toEqual([])
  })

  it('still names something, so filtering the list above has not emptied it', () => {
    expect(CREDENTIAL_ENVIRONMENT_VARIABLES.length).toBeGreaterThan(0)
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
