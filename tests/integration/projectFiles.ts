/**
 * @file The project's own files, for the tests that make a claim about the codebase rather than
 * about a request - that accounts are created in one place, that notebooks are queried in one
 * place. Found on disk, so a file nobody remembered is still subject to the rule.
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

export function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)

    return entry.isDirectory() ? filesUnder(path) : [path]
  })
}

export const isTest = (file: string) => /\.test\.[cm]?[jt]sx?$/.test(file)

// The generated ORM client can query any table there is - that is what an ORM is - so it is the
// application's own code the rules below are about, not the client it calls.
export const isGenerated = (file: string) => file.startsWith('lib/generated/')
