import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

interface WorkflowStep {
  name?: string
  id?: string
  run?: string
  uses?: string
  if?: unknown
  'continue-on-error'?: unknown
  env?: Record<string, string>
}

interface WorkflowJob {
  steps?: WorkflowStep[]
  if?: unknown
  services?: Record<string, { image?: string }>
  'continue-on-error'?: unknown
}

interface PushTrigger {
  branches?: string[]
  paths?: string[]
  'paths-ignore'?: string[]
}

interface DeployWorkflow {
  on?: { push?: PushTrigger }
  jobs?: Record<string, WorkflowJob>
}

const WORKFLOW_PATH = '.github/workflows/deploy.yml'

// A workflow that cannot be read is the one case where every assertion below would otherwise
// hold vacuously, so the reason is carried to the guard rather than thrown before a test reports.
function readDeployWorkflow(): { workflow: DeployWorkflow; unreadable: string | null } {
  try {
    const parsed: unknown = parse(readFileSync(WORKFLOW_PATH, 'utf8'))

    if (parsed === null || typeof parsed !== 'object') {
      return { workflow: {}, unreadable: `${WORKFLOW_PATH} holds no workflow` }
    }

    return { workflow: parsed as DeployWorkflow, unreadable: null }
  } catch (error) {
    return { workflow: {}, unreadable: `${WORKFLOW_PATH} could not be read: ${String(error)}` }
  }
}

const { workflow, unreadable } = readDeployWorkflow()

// What makes any of the steps below run. A workflow that names main here deploys what landed on
// main; one triggered any other way deploys when somebody asks it to, and every assertion over
// the order of its steps goes on holding while nothing reaches them.
const pushTrigger = workflow.on?.push ?? {}

const pushedBranches = pushTrigger.branches ?? []

// A path filter is that same silence one level in: the trigger goes on naming main while a push
// that touches nothing the filter lists runs no suite, deploys nothing, and reports no failure.
const pathFiltersIn = (push: PushTrigger) =>
  (['paths', 'paths-ignore'] as const).filter((filter) => push[filter] !== undefined)

const pathFilters = pathFiltersIn(pushTrigger)

const runsTheSuite = (step: WorkflowStep) => step.run?.includes('npm run check') ?? false

const deploysTheApplication = (step: WorkflowStep) => step.run?.includes('vercel deploy') ?? false

// A bare `vercel deploy` is a deploy, but of a preview: it lands on a URL minted for that run,
// which no reviewer was given and which the next run replaces. Production is the term that makes
// it the stable public one, so the step is only found by naming it -- in either of the two ways
// the CLI takes it, since the property is where the deploy lands rather than which flag said so.
const PRODUCTION_TARGET = /--prod\b|--target[= ]production\b/

const deploysToProduction = (step: WorkflowStep) =>
  deploysTheApplication(step) && PRODUCTION_TARGET.test(step.run ?? '')

// Both migration steps run the same command; only the production one is handed a connection
// string from the repository's secrets rather than from the throwaway branch created above it.
const migratesProduction = (step: WorkflowStep) =>
  (step.run?.includes('npm run migrate') ?? false) &&
  (step.env?.DIRECT_DATABASE_URL?.includes('secrets.') ?? false)

// Steps only stop each other within a single job, so the gate is whichever job runs the suite.
const gate = Object.values(workflow.jobs ?? {}).find((job) => job.steps?.some(runsTheSuite))
const steps = gate?.steps ?? []

const suite = steps.findIndex(runsTheSuite)
const deploy = steps.findIndex(deploysToProduction)
const productionMigration = steps.findIndex(migratesProduction)

// Found by the command alone rather than by `deploysToProduction`, so that the two terms of that
// one step fail apart: losing the production target loses the stable URL, losing the prebuilt
// artefact ships something the suite never ran against, and a step that dropped one is not to be
// reported as having dropped the other.
const deployedBundle = steps.find(deploysTheApplication)?.run ?? ''

// The suite's database is a service container of the gate job, which the runner reaches over the
// loopback address and nothing outside the runner can reach at all.
const services = Object.values(gate?.services ?? {})

const throwawayDatabaseService = services.some(({ image }) => image?.startsWith('postgres:') ?? false)

const ON_THE_RUNNER = /@(localhost|127\.0\.0\.1)[:/]/

const suiteConnectionStrings = (['DATABASE_URL', 'DIRECT_DATABASE_URL'] as const).map((variable) => {
  const value = steps[suite]?.env?.[variable]

  return { variable, value, onTheRunner: ON_THE_RUNNER.test(value ?? '') }
})

// Reported instead of the bare name, since the three ways of losing the guarantee below would
// otherwise print the same two names and leave the workflow's actual value out of the report.
const asAssignment = ({ variable, value }: { variable: string; value?: string }) =>
  `${variable}: ${value ?? '(unset)'}`

// The two scripts below are read here rather than beside `package.json` because the property they
// hold up is the workflow's: `npm run check` is the command the gate step runs, and `npm run build`
// is the command Vercel runs for the deploy step above. Read anywhere else they would be
// assertions about a manifest instead of about the gate.
const packageScripts: Record<string, string> =
  (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> })
    .scripts ?? {}

// A step that runs `npm run check` names a script, not a command, and a layer can be dropped one
// script further down while the step goes on reading the same. What the gate runs is what the
// name expands to, so every term below is read off the expansion. The `--` that hands arguments
// on to a script goes the way npm sends it, which is nowhere: npm strips the first one, and what
// stood after it reaches the command as an argument of its own. A script that names itself is
// left unexpanded rather than followed forever.
function expandNpmScripts(
  command: string,
  scripts: Record<string, string>,
  expanded: ReadonlySet<string> = new Set(),
): string {
  return command.replace(/npm run (\S+)(\s+--(?=\s|$))?/g, (whole, name: string) => {
    const script = scripts[name]

    return script === undefined || expanded.has(name)
      ? whole
      : expandNpmScripts(script, scripts, new Set([...expanded, name]))
  })
}

// `continue-on-error` is not the only way a step can fail quietly. A command whose failure is
// caught in the shell leaves the step, the job and the run green whatever it reported, and reads
// as innocuous -- `|| true` and `|| echo "the suite is red"` cost exactly the same, and so does
// any other catch that ends in a zero exit. A catch that exits nonzero is the opposite thing and
// is left alone: it fails the step the command would otherwise have passed. The catch can sit on
// either side of the `npm run` boundary, on the step or on the script it names, so the expansion
// is what is read.
const HIDES_A_FAILURE = /\|\|(?![^&|\n]*\bexit\s+[1-9])/

// One command out of the several the gate runs: the typecheck and the lint before it fail loudly
// on their own, and it is the test run that can be narrowed while every assertion here goes on
// passing. It ends where the command does -- at the next command, or at the end of the line, a
// step written as a block carrying more lines after this one.
const vitestInvocationIn = (command: string) => command.match(/\bvitest\b[^&|;\n]*/)?.[0] ?? ''

const gateCommand = expandNpmScripts(steps[suite]?.run ?? '', packageScripts)

const vitestRun = vitestInvocationIn(gateCommand)

// Vitest handed none of these runs every layer the config defines, whatever they are called and
// however many there are, so what the gate runs is read as the absence of a narrowing rather than
// as the presence of each layer's name -- which would have to be kept in step with the config to
// go on meaning anything. A config of its own is here because the layers are defined in one, so a
// run pointed at another is a run over whatever layers that one declares. A flag that only
// changes how the run is reported narrows nothing and is nobody's business here.
const NARROWING_FLAGS =
  /^(--project|--exclude|--dir|--root|--shard|--changed|--config|--testNamePattern|-t)(=|$)/

// A bare word among the arguments is a path to run instead of the suite -- `related` being that
// same filter spelt as a subcommand -- unless the flag before it is one that takes a value, which
// is what `--reporter dot` and `--outputFile reports/junit.xml` are. Only the flags that certainly
// take one are listed, so a flag this does not know leaves the word after it read as a filter: a
// run that is whole and reported as narrowed is an argument at a glance, and a run that is
// narrowed and reported as whole is the thing this file exists to prevent.
const TAKES_A_VALUE =
  /^(--reporter|--outputFile|--environment|--pool|--retry|--bail|--maxWorkers|--minWorkers|--maxConcurrency|--coverage\.[\w.]+)$/

function narrowsTheRun(command: string): boolean {
  const [, ...tokens] = command.trim().split(/\s+/)

  // `run` is the subcommand, not a path; anything else standing first is read as one.
  const commandArguments = tokens[0] === 'run' ? tokens.slice(1) : tokens

  return commandArguments.some((argument, index) =>
    argument.startsWith('-')
      ? NARROWING_FLAGS.test(argument)
      : !TAKES_A_VALUE.test(commandArguments[index - 1] ?? ''),
  )
}

// What the deploy step above ships is whatever building the project produced, and building it
// runs more than one command: `vercel.json` may name a build command of its own, npm runs
// `postinstall` on the install before it, and `prebuild` and `postbuild` around the build script
// itself -- `prebuild` being the idiomatic place to put something in front of a build, and so the
// place this would be spelt if it were spelt at all. Each is expanded the same way, because a
// seed can be added one script further down just as easily.
const vercelBuildCommand = (
  JSON.parse(readFileSync('vercel.json', 'utf8')) as { buildCommand?: string }
).buildCommand

const buildCommand = vercelBuildCommand ?? packageScripts.build

function buildCommandsIn(
  vercelBuild: string | undefined,
  scripts: Record<string, string>,
): { name: string; command: string }[] {
  return [
    { name: 'vercel.json buildCommand', command: vercelBuild },
    ...(['postinstall', 'prebuild', 'build', 'postbuild'] as const).map((name) => ({
      name,
      command: scripts[name],
    })),
  ]
    .filter(({ command }) => command !== undefined)
    .map(({ name, command }) => ({ name, command: expandNpmScripts(command ?? '', scripts) }))
}

const commandsThatBuild = buildCommandsIn(vercelBuildCommand, packageScripts)

// Read as the word rather than as any one spelling: the seed script run outright, `prisma db
// seed`, or the `prisma migrate` subcommands that fire the seed hook a `prisma.config.ts` may
// declare. Seeding is the deployer's own step against production, and a build that did it would
// do it on every preview deploy as well -- resetting the two accounts a reviewer is signed in as,
// on every branch push, and taking their sessions with it.
const SEEDING = /\bseed\b|\bmigrate\s+(reset|dev)\b/

describe('the deploy workflow', () => {
  it('names a suite, a production deploy and a production migration, without which every assertion over their order holds vacuously', () => {
    expect(unreadable).toBeNull()
    expect(steps.length).toBeGreaterThan(0)
    expect(
      Object.entries({ suite, deploy, productionMigration })
        .filter(([, index]) => index === -1)
        .map(([step]) => step),
    ).toEqual([])
  })

  it('runs on every push to main, without which the gate below is never reached at all', () => {
    expect(pushedBranches).toContain('main')
    expect(pathFilters).toEqual([])
  })

  it('runs the suite before the deploy and before the production migration, so a red commit reaches neither', () => {
    expect(suite).toBeLessThan(deploy)
    expect(suite).toBeLessThan(productionMigration)
  })

  it('deploys the bundle that is already built, so what ships is the artefact the suite ran against', () => {
    expect(deployedBundle).toContain('--prebuilt')
  })

  it('lets no step up to and including the suite fail quietly, which would carry a red commit past the gate', () => {
    expect(
      steps
        .slice(0, suite + 1)
        .filter((step) => (step['continue-on-error'] ?? false) !== false)
        .map((step) => step.name),
    ).toEqual([])
  })

  it('lets no step up to and including the suite discard its own exit code, which continue-on-error forbids only in YAML', () => {
    expect(
      steps
        .slice(0, suite + 1)
        .filter((step) => HIDES_A_FAILURE.test(expandNpmScripts(step.run ?? '', packageScripts)))
        .map((step) => step.name),
    ).toEqual([])
  })

  it('gives neither the deploy nor the production migration a condition, which would run it despite a red suite', () => {
    expect(
      steps
        .filter((step) => deploysToProduction(step) || migratesProduction(step))
        .filter((step) => step.if !== undefined)
        .map((step) => step.name),
    ).toEqual([])
  })

  it('gives no step up to and including the suite a condition, since a skipped suite is not a failed suite', () => {
    expect(
      steps
        .slice(0, suite + 1)
        .filter((step) => step.if !== undefined)
        .map((step) => step.name),
    ).toEqual([])
  })

  it('lets the gate job fail the run, so a red suite is a red build and not merely a skipped deploy', () => {
    expect(gate?.['continue-on-error'] ?? false).toBe(false)
  })

  it('gives the gate job no condition of its own, since a job that never ran is not a job that passed', () => {
    expect(gate?.if).toBeUndefined()
  })

  it('hands the suite both of its connection strings, without which every assertion over them holds vacuously', () => {
    expect(
      suiteConnectionStrings.filter(({ value }) => value === undefined).map(asAssignment),
    ).toEqual([])
  })

  it('points both of them at a database on the runner, which is the throwaway one', () => {
    expect(
      suiteConnectionStrings.filter(({ onTheRunner }) => !onTheRunner).map(asAssignment),
    ).toEqual([])
  })

  it('stands that database up as a service of the gate job, without which the strings reach nothing', () => {
    expect(throwawayDatabaseService).toBe(true)
  })

  it('hands the suite no connection string from the repository secrets, which are production', () => {
    expect(
      suiteConnectionStrings
        .filter(({ value }) => value?.includes('secrets.') ?? false)
        .map(asAssignment),
    ).toEqual([])
  })

  it('gates on the whole suite, since a run narrowed to part of it leaves the gate in place and gating less', () => {
    expect(gateCommand).toMatch(/\bvitest\b/)
    expect(narrowsTheRun(vitestRun)).toBe(false)
  })

  it('is deployed by a build that seeds nothing, since a seeding build would seed every preview deploy too', () => {
    expect(buildCommand).toBeDefined()
    expect(
      commandsThatBuild
        .filter(({ command }) => SEEDING.test(command))
        .map(({ name, command }) => `${name}: ${command}`),
    ).toEqual([])
  })

  it('runs the suite through a command that names no secret, since a shell prefix would override the env above it', () => {
    expect(steps[suite]?.run ?? '').not.toContain('secrets.')
  })
})

describe('the reading of what a named script runs', () => {
  const scripts = {
    check: 'npm run typecheck && npm run test',
    typecheck: 'tsc --noEmit',
    test: 'vitest run',
    circular: 'npm run circular',
  }

  const runs = (command: string) => expandNpmScripts(command, scripts)

  it('reads through a name to the commands it stands for, however many names deep', () => {
    expect(runs('npm run check')).toBe('tsc --noEmit && vitest run')
  })

  it('carries what was passed to the name through to the command', () => {
    expect(runs('npm run test -- --project unit')).toBe('vitest run --project unit')
    expect(runs('npm run test -- unit')).toBe('vitest run unit')
  })

  it('leaves a name that stands for itself, rather than following it forever', () => {
    expect(runs('npm run circular')).toBe('npm run circular')
  })

  it('leaves a name it cannot find, since a script that is not there stands for nothing', () => {
    expect(runs('npm run absent')).toBe('npm run absent')
  })
})

describe('the reading of a deploy that reaches production', () => {
  const deploys = (run: string) => deploysToProduction({ run })

  it('reads the deploy this workflow makes, without which the cases below prove nothing', () => {
    expect(deploys('vercel deploy --prebuilt --prod')).toBe(true)
  })

  it('reads a production deploy however the CLI spells the target', () => {
    expect(deploys('vercel deploy --prebuilt --target=production')).toBe(true)
    expect(deploys('vercel deploy --prebuilt --target production')).toBe(true)
  })

  it('does not read a preview deploy, which lands on a URL nobody was given', () => {
    expect(deploys('vercel deploy')).toBe(false)
    expect(deploys('vercel deploy --prebuilt')).toBe(false)
  })
})

describe('the reading of a test run narrowed to part of the suite', () => {
  it('reads no narrowing in the run this gate makes, without which the cases below prove nothing', () => {
    expect(narrowsTheRun('vitest run')).toBe(false)
  })

  it('reads a run filtered to a layer', () => {
    expect(narrowsTheRun('vitest run --project unit')).toBe(true)
    expect(narrowsTheRun('vitest run --project=unit')).toBe(true)
    expect(narrowsTheRun("vitest run --exclude 'tests/integration/**'")).toBe(true)
  })

  it('reads a run filtered to a path, wherever the path stands', () => {
    expect(narrowsTheRun('vitest run lib app')).toBe(true)
    expect(narrowsTheRun('vitest run --silent lib/')).toBe(true)
    expect(narrowsTheRun('vitest run --dir lib')).toBe(true)
    expect(narrowsTheRun('vitest run --root .')).toBe(true)
  })

  it('reads a path the flag before it was never going to take as a value', () => {
    expect(narrowsTheRun('vitest run --silent unit')).toBe(true)
    expect(narrowsTheRun('vitest run --coverage lib')).toBe(true)
    expect(narrowsTheRun('vitest run --no-coverage unit')).toBe(true)
  })

  it('reads the filter spelt as a subcommand rather than as an argument', () => {
    expect(narrowsTheRun('vitest related lib/notebooks/notebookStore.ts')).toBe(true)
    expect(narrowsTheRun('vitest related')).toBe(true)
  })

  it('reads a run filtered to a shard, a name, or what a commit changed', () => {
    expect(narrowsTheRun('vitest run --shard=1/2')).toBe(true)
    expect(narrowsTheRun('vitest run -t tenancy')).toBe(true)
    expect(narrowsTheRun('vitest run --testNamePattern tenancy')).toBe(true)
    expect(narrowsTheRun('vitest run --changed HEAD~1')).toBe(true)
  })

  it('reads a run handed a config other than the one the layers are defined in', () => {
    expect(narrowsTheRun('vitest run --config vitest.unit.config.ts')).toBe(true)
  })

  it('is not tripped by a flag that only changes how the run is reported', () => {
    expect(narrowsTheRun('vitest run --reporter=dot')).toBe(false)
    expect(narrowsTheRun('vitest run --reporter dot')).toBe(false)
    expect(narrowsTheRun('vitest run --coverage --silent')).toBe(false)
  })

  it('is not tripped by a value the flag before it is taking, path though it reads as one', () => {
    expect(narrowsTheRun('vitest run --reporter=junit --outputFile reports/junit.xml')).toBe(false)
    expect(narrowsTheRun('vitest run --coverage.reportsDirectory coverage/ci')).toBe(false)
  })
})

describe('the reading of a failure a step hides from the run', () => {
  const hides = (command: string) => HIDES_A_FAILURE.test(command)

  it('reads none in the commands this gate runs, without which the cases below prove nothing', () => {
    expect(hides('npm ci')).toBe(false)
    expect(hides('tsc --noEmit && eslint . && vitest run')).toBe(false)
  })

  it('reads a failure caught and let go, whatever the catch is written as', () => {
    expect(hides('npm run check || true')).toBe(true)
    expect(hides('npm run check || echo "the suite is red"')).toBe(true)
    expect(hides('npm run check || :')).toBe(true)
    expect(hides('npm run check || exit 0')).toBe(true)
  })

  it('is not tripped by a catch that fails the step the command would have passed', () => {
    expect(hides('[ -n "$DIRECT_DATABASE_URL" ] || exit 1')).toBe(false)
    expect(hides('npm run migrate || { echo "::error::migration failed"; exit 1; }')).toBe(false)
  })
})

describe('the reading of a build that seeds', () => {
  const seeds = (command: string) => SEEDING.test(command)

  it('reads none in the build this project ships, without which the cases below prove nothing', () => {
    expect(seeds('next build')).toBe(false)
    expect(seeds('prisma generate')).toBe(false)
    expect(seeds('prisma migrate deploy')).toBe(false)
  })

  it('reads seeding however the command spells it', () => {
    expect(seeds('tsx prisma/seed.ts && next build')).toBe(true)
    expect(seeds('prisma db seed && next build')).toBe(true)
    expect(seeds('npm run seed && next build')).toBe(true)
  })

  it('reads the migrate subcommands that fire a configured seed hook', () => {
    expect(seeds('prisma migrate reset --force && next build')).toBe(true)
    expect(seeds('prisma migrate dev && next build')).toBe(true)
  })
})

describe('the reading of a test run inside the command a step names', () => {
  it('reads the run out from among the commands that stand beside it', () => {
    expect(vitestInvocationIn('tsc --noEmit && eslint . && vitest run')).toBe('vitest run')
  })

  it('stops at the end of the line, so a step of several reads only the command that runs tests', () => {
    expect(vitestInvocationIn('vitest run\necho "the suite is green"')).toBe('vitest run')
  })

  it('reads nothing out of a command that runs no tests at all', () => {
    expect(vitestInvocationIn('tsc --noEmit && eslint .')).toBe('')
  })
})

describe('the reading of a filter on what a push runs', () => {
  it('reads one under either of the names a trigger takes it by', () => {
    expect(pathFiltersIn({ branches: ['main'], paths: ['docs/**'] })).toEqual(['paths'])
    expect(pathFiltersIn({ branches: ['main'], 'paths-ignore': ['docs/**'] })).toEqual([
      'paths-ignore',
    ])
  })

  it('reads none on a trigger that names only the branch', () => {
    expect(pathFiltersIn({ branches: ['main'] })).toEqual([])
  })
})

describe('the reading of the commands a deployment is built by', () => {
  it('reads the build script and the lifecycle scripts npm runs around it', () => {
    expect(
      buildCommandsIn(undefined, {
        postinstall: 'prisma generate',
        prebuild: 'echo before',
        build: 'next build',
        postbuild: 'echo after',
      }),
    ).toEqual([
      { name: 'postinstall', command: 'prisma generate' },
      { name: 'prebuild', command: 'echo before' },
      { name: 'build', command: 'next build' },
      { name: 'postbuild', command: 'echo after' },
    ])
  })

  it('reads the build command vercel.json names, which stands in place of npm’s', () => {
    expect(buildCommandsIn('turbo build', {})).toEqual([
      { name: 'vercel.json buildCommand', command: 'turbo build' },
    ])
  })

  it('reads through a name to the command it stands for, here as anywhere', () => {
    expect(buildCommandsIn(undefined, { build: 'npm run compile', compile: 'next build' })).toEqual([
      { name: 'build', command: 'next build' },
    ])
  })
})
