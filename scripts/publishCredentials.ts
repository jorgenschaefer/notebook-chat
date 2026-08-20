/**
 * Publishes the credentials in `.env` to the two places that need them: Vercel, where the
 * application reads them, and GitHub Actions, where the pipeline does.
 *
 * Run it by hand, from the repository root:
 *
 *     node scripts/publishCredentials.ts            # says what it would do
 *     node scripts/publishCredentials.ts --apply    # does it
 *
 * Credentials go to Vercel as `sensitive`, which is write-only: the value goes in and
 * nothing can read it back out, not the dashboard, not `vercel pull`, not a leaked project
 * token. That is the point of this script existing. The cost is that the pipeline cannot
 * read production values either, so the one credential it genuinely needs is copied into a
 * GitHub secret here, from the same source, in the same run.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseArgs, parseEnv } from 'node:util'

/** Where a managed variable belongs, and how it is stored once it gets there. */
type Destination = {
  variable: string
  /** `remove` is for variables that were put in Vercel by mistake and the application never reads. */
  vercel: 'sensitive' | 'plain' | 'remove'
  github: boolean
  /**
   * True where the production value differs from the development one, so `.env` carries it
   * commented out above the live line. Publishing the live value for one of these would put a
   * development database behind the deployed application, which is the worst thing this script
   * could do, so a missing override is an error rather than a fallback.
   */
  differsFromDevelopment?: boolean
}

const MANAGED: Destination[] = [
  { variable: 'DATABASE_URL', vercel: 'sensitive', github: false, differsFromDevelopment: true },
  {
    variable: 'DIRECT_DATABASE_URL',
    vercel: 'sensitive',
    github: true,
    differsFromDevelopment: true,
  },
  { variable: 'GEMINI_API_KEY', vercel: 'sensitive', github: false },
  // The model id is configuration, not a credential. Sensitive would only make it harder to read
  // back the answer to "which model is deployed right now".
  { variable: 'GEMINI_CHAT_MODEL', vercel: 'plain', github: false },
  { variable: 'BLOB_READ_WRITE_TOKEN', vercel: 'sensitive', github: false },
  { variable: 'SEED_USER_A_EMAIL', vercel: 'sensitive', github: false },
  { variable: 'SEED_USER_A_PASSWORD', vercel: 'sensitive', github: false },
  { variable: 'SEED_USER_B_EMAIL', vercel: 'sensitive', github: false },
  { variable: 'SEED_USER_B_PASSWORD', vercel: 'sensitive', github: false },
  // CI credentials that let their holder create and drop database branches. They are already
  // GitHub secrets; the application never reads them, so they have no business in Vercel.
  { variable: 'NEON_API_KEY', vercel: 'remove', github: false },
  { variable: 'NEON_PROJECT_ID', vercel: 'remove', github: false },
]

/** The seed script refuses anything shorter, so publishing one guarantees a failure later. */
const SHORTEST_SEED_PASSWORD = 12

const SOURCE = '.env'

/** A commented-out assignment, which is how `.env` carries a production value it must not load. */
const COMMENTED_ASSIGNMENT = /^#\s*([A-Z][A-Z0-9_]*=.*)$/

/**
 * The production values, which are the commented ones where they exist and the live ones
 * otherwise. The commented lines are uncommented and handed back to the same parser rather than
 * split by hand, so a quoted value means the same thing in both halves of the file.
 */
function productionValues(raw: string): Record<string, string | undefined> {
  const overrides = parseEnv(
    raw
      .split('\n')
      .map((line) => COMMENTED_ASSIGNMENT.exec(line)?.[1])
      .filter((assignment) => assignment !== undefined)
      .join('\n'),
  )

  return { ...parseEnv(raw), ...overrides }
}

/** Everything wrong with the source, gathered in one pass so one run reports all of it. */
function problemsWith(
  values: Record<string, string | undefined>,
  live: Record<string, string | undefined>,
): string[] {
  const problems: string[] = []

  for (const { variable, vercel, differsFromDevelopment } of MANAGED) {
    if (vercel === 'remove') continue

    const value = values[variable]
    if (!value) {
      problems.push(`${variable} is missing from ${SOURCE}; it cannot be published.`)
      continue
    }

    if (differsFromDevelopment && value === live[variable]) {
      problems.push(
        `${variable} has no commented production value in ${SOURCE}, so this would publish the ` +
          `development one; the deployed application would then read the wrong database.`,
      )
    }

    if (variable.endsWith('PASSWORD') && value.length < SHORTEST_SEED_PASSWORD) {
      problems.push(
        `${variable} is ${value.length} characters; the seed script refuses anything under ` +
          `${SHORTEST_SEED_PASSWORD} and would create no accounts.`,
      )
    }
  }

  return problems
}

function vercel(args: string[], value?: string): void {
  execFileSync('npx', ['--yes', 'vercel@latest', ...args], {
    input: value ?? '',
    stdio: ['pipe', 'ignore', 'inherit'],
  })
}

function publish({ variable, vercel: storage, github }: Destination, value: string): void {
  if (storage === 'remove') {
    // Absent is the desired end state, and `rm` fails loudly when it is already absent.
    try {
      vercel(['env', 'rm', variable, 'production', '--yes'])
    } catch {
      // already gone
    }
    return
  }

  // `--force` overwrites in place, so production is never briefly missing a variable the way a
  // remove-then-add would leave it. The value goes over stdin, never a command line, so it stays
  // out of the process table and out of shell history.
  const sensitivity = storage === 'sensitive' ? '--sensitive' : '--no-sensitive'
  vercel(['env', 'add', variable, 'production', sensitivity, '--force'], value)

  if (github) {
    execFileSync('gh', ['secret', 'set', variable], {
      input: value,
      stdio: ['pipe', 'ignore', 'inherit'],
    })
  }
}

function main(): void {
  const { values: flags } = parseArgs({ options: { apply: { type: 'boolean', default: false } } })

  const raw = readFileSync(SOURCE, 'utf8')
  const values = productionValues(raw)
  const live = parseEnv(raw)

  const problems = problemsWith(values, live)
  if (problems.length > 0) {
    console.error(`${SOURCE} is not ready to publish:\n`)
    for (const problem of problems) console.error(`  - ${problem}`)
    console.error('\nNothing was published.')
    process.exit(1)
  }

  for (const destination of MANAGED) {
    const { variable, vercel: storage, github, differsFromDevelopment } = destination
    const value = values[variable]

    // Lengths, never values: this output is the one that ends up pasted into a chat window.
    const where =
      storage === 'remove'
        ? 'remove from Vercel'
        : `Vercel (${storage})${github ? ' + GitHub secret' : ''}`
    const source = differsFromDevelopment ? ', from the commented production line' : ''
    const size = value ? `${value.length} chars` : 'absent'

    console.log(`${flags.apply ? 'publishing' : 'would publish'} ${variable} → ${where}`)
    console.log(`    ${size}${source}`)

    if (flags.apply && (value || storage === 'remove')) publish(destination, value ?? '')
  }

  if (!flags.apply) {
    console.log('\nNothing was written. Re-run with --apply to publish.')
    return
  }

  console.log('\nPublished. VERCEL_TOKEN, VERCEL_ORG_ID and VERCEL_PROJECT_ID are not in')
  console.log(`${SOURCE} and are not managed here; they are set as GitHub secrets by hand.`)
}

main()
