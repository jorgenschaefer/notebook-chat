/**
 * @file The project's own files, for the tests that drive every route the application has rather
 * than being told which ones exist. Found on disk, so a route nobody remembered is still driven.
 */
import { readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Every file under a directory, of the given extensions where some are named. A directory that is
 * not there is a mistake rather than an empty answer, and says so by failing to be read: a check
 * over a directory nobody has produced would otherwise pass over nothing and report it as clean.
 */
export function filesUnder(directory: string, extensions?: string[]): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !extensions || extensions.includes(extname(file)))
}

/**
 * A module on disk, imported as the framework would import it.
 *
 * The path is turned into a URL first: an import of a bare path would be resolved against this
 * file rather than against the project, and a Windows path would not be a valid specifier at all.
 */
export async function importModuleOnDisk(file: string): Promise<Record<string, unknown>> {
  return import(/* @vite-ignore */ pathToFileURL(join(process.cwd(), file)).href)
}
