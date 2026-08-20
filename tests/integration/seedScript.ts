import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export interface SeedRun {
  exitCode: number
  /** Everything the run wrote, on either stream. */
  output: string
  errorOutput: string
}

// The script is run the way an operator runs it, as its own process: refusing bad credentials
// means exiting non-zero, and a function call has no exit code to assert on.
export async function runSeed(environment: Record<string, string | undefined>): Promise<SeedRun> {
  const childEnvironment: NodeJS.ProcessEnv = { ...process.env }

  for (const [name, value] of Object.entries(environment)) {
    if (value === undefined) delete childEnvironment[name]
    else childEnvironment[name] = value
  }

  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', 'prisma/seed.ts'],
      { env: childEnvironment },
    )
    return { exitCode: 0, output: stdout + stderr, errorOutput: stderr }
  } catch (failure) {
    const { code, stdout, stderr } = failure as { code: number; stdout: string; stderr: string }
    return { exitCode: code, output: stdout + stderr, errorOutput: stderr }
  }
}

