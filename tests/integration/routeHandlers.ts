/**
 * @file Which route handlers the application has, and which of them the queue invokes - the
 * mechanism the tenancy and authentication tests are both driven from. Found on disk and read
 * from the deployment configuration rather than listed, so that a route nobody remembered to
 * write down still has to answer for itself.
 */
import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import vercelConfiguration from '@/vercel.json'

/** Every extension the framework will treat as a route handler, not only the one in use today. */
const ROUTE_HANDLER_FILES = /^route\.(ts|tsx|js|jsx|mts|mjs)$/

function routeHandlersUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)

    if (entry.isDirectory()) return routeHandlersUnder(path)

    return ROUTE_HANDLER_FILES.test(entry.name) ? [relative(process.cwd(), path)] : []
  })
}

/** Every route handler in the application. */
export const allRouteHandlers = routeHandlersUnder('app/api')

/**
 * Queue consumers, which no visitor can reach: a `queue/v2beta` trigger makes the function
 * unreachable from the internet and invokable only by the queue infrastructure. Derived from the
 * deployment configuration rather than listed, so the exemption follows the consumers as they
 * change.
 */
export const queueConsumers = Object.entries(vercelConfiguration.functions ?? {})
  .filter(([, settings]) => 'experimentalTriggers' in settings)
  .map(([path]) => path)

/** The handler module a route's file exports, ready to be called as the framework would. */
export async function importRouteHandlers(route: string): Promise<Record<string, unknown>> {
  return import(/* @vite-ignore */ pathToFileURL(join(process.cwd(), route)).href)
}
