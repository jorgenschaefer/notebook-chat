/**
 * @file Which route handlers the application has, which methods each of them answers, which of
 * them the queue invokes, and how what one answers is read - the mechanism the tenancy, the
 * authentication and the two privacy checks are all driven from. Found on disk and read from the
 * deployment configuration rather than listed, so that a route nobody remembered to write down
 * still has to answer for itself.
 */
import { basename } from 'node:path'
import type { NextRequest } from 'next/server'
import vercelConfiguration from '@/vercel.json'
import { filesUnder, importModuleOnDisk } from './projectFiles'

/** Every extension the framework will treat as a route handler, not only the one in use today. */
const ROUTE_HANDLER_FILES = /^route\.(ts|tsx|js|jsx|mts|mjs)$/

/**
 * Where a route handler is looked for, which is the whole of the application's tree rather than
 * the directory the routes happen to share today: a `route` file answers a request from wherever
 * it sits, so one put down outside `app/api` is a route like any other and a route no check here
 * could see.
 */
export const WHERE_ROUTE_HANDLERS_LIVE = 'app'

/** Every route file under a directory, told by its name, which is how the framework tells one. */
export const routeHandlerFilesUnder = (directory: string): string[] =>
  filesUnder(directory).filter((file) => ROUTE_HANDLER_FILES.test(basename(file)))

/** Every route handler in the application. */
export const allRouteHandlers = routeHandlerFilesUnder(WHERE_ROUTE_HANDLERS_LIVE)

/**
 * Queue consumers, which no visitor can reach: a `queue/v2beta` trigger makes the function
 * unreachable from the internet and invokable only by the queue infrastructure. Derived from the
 * deployment configuration rather than listed, so the exemption follows the consumers as they
 * change.
 */
export const queueConsumers = Object.entries(vercelConfiguration.functions ?? {})
  .filter(([, settings]) => 'experimentalTriggers' in settings)
  .map(([path]) => path)

/** What a route file exports: its handlers, by the method each answers. */
export type RouteHandlers = Record<string, unknown>

/** One of those handlers, called as the framework calls it. */
export type RouteHandler = (
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>

/**
 * The methods a route file answers by exporting a handler of that name.
 *
 * `HEAD` and `OPTIONS` are in the list because the framework answers an exported one in
 * preference to the answer it would have worked out itself - from the `GET` handler for the
 * first, from what the file exports for the second. That makes either of them a way into the
 * application like any other, and a way in that no check looked for is a way in nothing guards.
 */
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

/** Which of them one route file answers, which is what exporting a handler of that name means. */
export const methodsAnsweredBy = (handlers: RouteHandlers): string[] =>
  HTTP_METHODS.filter((method) => typeof handlers[method] === 'function')

/**
 * All of a response that a check over what a route gives away has to look through: every header
 * and then the body, and beside them the same again with its escapes written out.
 *
 * Not the response byte for byte, and not meant to be - what it is for is being searched, and
 * what a search has to see is every spelling a value could have reached the browser in.
 */
export async function everythingSearchableIn(response: Response): Promise<string> {
  const headers = [...response.headers].map(([name, value]) => `${name}: ${value}`).join('\n')

  return alsoAsItUnescapes(`${headers}\n${await response.text()}`)
}

/**
 * The same answer with its escaped characters written out beside it, because a value escaped into
 * a URL is still that value: a browser handed `sources%2Fa-source.pdf` reads the file's place off
 * it without being asked, and a search for a slash would walk straight past.
 *
 * One escape at a time, and only those standing for a plain character. An answer is not a URL and
 * may hold a per-cent that begins no escape at all - a percentage, the `%PDF-` a file opens with -
 * so unescaping the whole of it in one go would fail on that one character and leave every real
 * escape in it unread, which is a search quietly doing nothing.
 *
 * Written out beside what arrived rather than in place of it, so an answer that was never escaped
 * is read exactly as it was sent.
 */
function alsoAsItUnescapes(readable: string): string {
  const unescaped = readable.replace(/%[0-7][0-9a-f]/gi, (escaped) =>
    String.fromCharCode(parseInt(escaped.slice(1), 16)),
  )

  return `${readable}\n${unescaped}`
}

/**
 * What each route on disk answers, method by method - which is how the framework decides it,
 * from what the file exports. A route gains a method by being edited rather than by being
 * created, so a table checked path by path would let the second one through unexamined.
 */
export async function methodsAnsweredOnDisk(): Promise<{ method: string; route: string }[]> {
  const answered = await Promise.all(
    allRouteHandlers.map(async (route) => {
      const handlers = await importModuleOnDisk(route)

      return methodsAnsweredBy(handlers).map((method) => ({ method, route }))
    }),
  )

  return answered.flat()
}
