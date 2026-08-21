import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

interface WorkflowStep {
  name?: string
  run?: string
  if?: unknown
  'continue-on-error'?: unknown
  env?: Record<string, string>
}

interface WorkflowJob {
  steps?: WorkflowStep[]
  'continue-on-error'?: unknown
}

interface DeployWorkflow {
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

const runsTheSuite = (step: WorkflowStep) => step.run?.includes('npm run check') ?? false

const deploysToProduction = (step: WorkflowStep) => step.run?.includes('vercel deploy') ?? false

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

describe('the deploy workflow', () => {
  it('names a suite, a deploy and a production migration, without which every assertion over their order holds vacuously', () => {
    expect(unreadable).toBeNull()
    expect(steps.length).toBeGreaterThan(0)
    expect(
      Object.entries({ suite, deploy, productionMigration })
        .filter(([, index]) => index === -1)
        .map(([step]) => step),
    ).toEqual([])
  })

  it('runs the suite before the deploy and before the production migration, so a red commit reaches neither', () => {
    expect(suite).toBeLessThan(deploy)
    expect(suite).toBeLessThan(productionMigration)
  })

  it('lets no step up to and including the suite fail quietly, which would carry a red commit past the gate', () => {
    expect(
      steps
        .slice(0, suite + 1)
        .filter((step) => (step['continue-on-error'] ?? false) !== false)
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
})
