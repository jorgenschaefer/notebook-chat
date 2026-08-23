/**
 * @file How every route the application has is driven: a plausible request to each method of
 * each one, as somebody signed in, against records somebody owns.
 *
 * One table rather than one per test, because two checks are driven from it and neither can be
 * written without it. The tenancy check hands one user's session along with another user's
 * records and requires to be told there is no such record; the privacy scan hands both of its
 * own and reads what comes back for anything about a stored file. A route added to the
 * application is written down here once, and both of them reach it.
 *
 * Hand-written, because only a caller knows what a route wants in its path and in its body -
 * and checked against the routes on disk by `howEveryRouteOnDiskIsDriven`, so that a route
 * nobody wrote down here fails rather than being passed over.
 */
import { NextRequest } from 'next/server'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'
import { methodsAnsweredOnDisk } from './routeHandlers'

/** Who is driving a route: the session they hold, and what signing in as them would take. */
export interface TheCallerOfARoute {
  session: string
  email: string
  password: string
}

/**
 * The records a route is addressed with. A message needs none, and neither does a citation: both
 * are reached through the notebook that holds them, so a notebook id is the whole of what
 * addresses one.
 *
 * There are two sources because the routes divide on what a source is made of - one is a PDF
 * with a file stored for it, the other a pasted body - and a route driven against the wrong kind
 * would answer for the kind rather than for the record, proving nothing about either.
 */
export interface TheRecordsARouteAddresses {
  notebookId: string
  sourceId: string
  textSourceId: string
}

/**
 * What a route answers about, which is what decides who may drive it and against whose records.
 *
 * The tenancy check reads this: a route that addresses a record its caller owns is driven
 * against somebody else's and must hide it, a route that addresses nothing but its caller has no
 * id of another user's to be driven against, and the last two answer nobody who owns anything -
 * signing in acts on a session, and the consumer answers the queue rather than a visitor.
 *
 * Which of them a route is put down as is therefore a security decision rather than housekeeping:
 * anything but the first takes the route out of the drive that proves it hides what is not its
 * caller's, and puts it behind somebody reading this line instead.
 */
export type WhatARouteAddresses =
  | 'a record its caller owns'
  | 'nothing but its caller'
  | 'a session rather than a record'
  | 'a delivery from the queue'

/** One method of one route, and the request that drives it. */
export interface DrivenRoute {
  path: string
  method: string
  addresses: WhatARouteAddresses
  requestBy(caller: TheCallerOfARoute, records: TheRecordsARouteAddresses): NextRequest
  /** The dynamic segments of the path, which the framework hands the handler separately. */
  routeParametersFrom?(records: TheRecordsARouteAddresses): Record<string, string>
}

type RequestDetails = NonNullable<ConstructorParameters<typeof NextRequest>[1]>

/** A request as the browser would send it: whatever the route needs, plus the session cookie. */
function requestCarrying(session: string, url: string, init: RequestDetails = {}): NextRequest {
  const headers = new Headers(init.headers)
  headers.set('cookie', `session=${encodeURIComponent(session)}`)

  return new NextRequest(url, { ...init, headers })
}

/** A body as a browser sends one, which every route that reads one is handed as JSON. */
const asJson = (body: unknown): RequestDetails => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

const at = (path: string) => `https://notebooklm.example${path}`

export const HOW_EVERY_ROUTE_IS_DRIVEN: DrivenRoute[] = [
  {
    path: 'app/api/auth/sign-in/route.ts',
    method: 'POST',
    addresses: 'a session rather than a record',
    // The one request that carries no session, because it is the request a session comes from.
    requestBy: ({ email, password }) =>
      new NextRequest(at('/api/auth/sign-in'), {
        method: 'POST',
        ...asJson({ email, password }),
      }),
  },
  {
    path: 'app/api/auth/sign-out/route.ts',
    method: 'POST',
    addresses: 'a session rather than a record',
    requestBy: ({ session }) =>
      requestCarrying(session, at('/api/auth/sign-out'), { method: 'POST' }),
  },
  {
    path: 'app/api/notebooks/route.ts',
    method: 'POST',
    addresses: 'nothing but its caller',
    requestBy: ({ session }) =>
      requestCarrying(session, at('/api/notebooks'), {
        method: 'POST',
        ...asJson({ title: 'a notebook of my own' }),
      }),
  },
  {
    path: 'app/api/notebooks/[notebookId]/route.ts',
    method: 'DELETE',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { notebookId }) =>
      requestCarrying(session, at(`/api/notebooks/${notebookId}`), { method: 'DELETE' }),
    routeParametersFrom: ({ notebookId }) => ({ notebookId }),
  },
  {
    path: 'app/api/notebooks/[notebookId]/chat/route.ts',
    method: 'POST',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { notebookId }) =>
      requestCarrying(session, at(`/api/notebooks/${notebookId}/chat`), {
        method: 'POST',
        ...asJson({ question: 'What is in their notebook?' }),
      }),
    routeParametersFrom: ({ notebookId }) => ({ notebookId }),
  },
  {
    path: 'app/api/notebooks/[notebookId]/conversation/route.ts',
    method: 'DELETE',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { notebookId }) =>
      requestCarrying(session, at(`/api/notebooks/${notebookId}/conversation`), {
        method: 'DELETE',
      }),
    routeParametersFrom: ({ notebookId }) => ({ notebookId }),
  },
  {
    path: 'app/api/notebooks/[notebookId]/sources/route.ts',
    method: 'GET',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { notebookId }) =>
      requestCarrying(session, at(`/api/notebooks/${notebookId}/sources`)),
    routeParametersFrom: ({ notebookId }) => ({ notebookId }),
  },
  {
    path: 'app/api/notebooks/[notebookId]/sources/route.ts',
    method: 'POST',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { notebookId }) =>
      requestCarrying(session, at(`/api/notebooks/${notebookId}/sources`), {
        method: 'POST',
        ...asJson({ title: 'a source of mine', body: 'in a notebook of theirs' }),
      }),
    routeParametersFrom: ({ notebookId }) => ({ notebookId }),
  },
  {
    path: 'app/api/notebooks/[notebookId]/sources/uploads/route.ts',
    method: 'POST',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { notebookId }) =>
      requestCarrying(session, at(`/api/notebooks/${notebookId}/sources/uploads`), {
        method: 'POST',
        ...asJson({ filename: 'mine.pdf', sizeInBytes: 4_096, contentType: 'application/pdf' }),
      }),
    routeParametersFrom: ({ notebookId }) => ({ notebookId }),
  },
  {
    // Addressed by a source id in the request body rather than in the path: the store hands the
    // route a pathname the browser chose, and the source it names is somebody's all the same.
    path: 'app/api/sources/uploads/token/route.ts',
    method: 'POST',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { sourceId }) =>
      requestCarrying(session, at('/api/sources/uploads/token'), {
        method: 'POST',
        ...asJson({
          type: 'blob.generate-client-token',
          payload: {
            pathname: blobPathnameForSource(sourceId),
            clientPayload: sourceId,
            multipart: false,
          },
        }),
      }),
  },
  {
    path: 'app/api/sources/[sourceId]/route.ts',
    method: 'DELETE',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { sourceId }) =>
      requestCarrying(session, at(`/api/sources/${sourceId}`), { method: 'DELETE' }),
    routeParametersFrom: ({ sourceId }) => ({ sourceId }),
  },
  {
    path: 'app/api/sources/[sourceId]/text/route.ts',
    method: 'GET',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { textSourceId }) =>
      requestCarrying(session, at(`/api/sources/${textSourceId}/text`)),
    routeParametersFrom: ({ textSourceId }) => ({ sourceId: textSourceId }),
  },
  {
    path: 'app/api/sources/[sourceId]/uploaded/route.ts',
    method: 'POST',
    addresses: 'a record its caller owns',
    requestBy: ({ session }, { sourceId }) =>
      requestCarrying(session, at(`/api/sources/${sourceId}/uploaded`), { method: 'POST' }),
    routeParametersFrom: ({ sourceId }) => ({ sourceId }),
  },
  {
    // Driven as the queue delivers to it and no closer: the delivery carries a signature this
    // application neither issues nor can forge, so what comes back is the consumer refusing a
    // delivery it cannot authenticate. That is still an answer, and an answer is what is read.
    path: 'app/api/queues/ingestion/route.ts',
    method: 'POST',
    addresses: 'a delivery from the queue',
    requestBy: (_caller, { sourceId }) =>
      new NextRequest(at('/api/queues/ingestion'), {
        method: 'POST',
        ...asJson({ sourceId }),
      }),
  },
]

/**
 * How each of these methods is driven - and a failure, rather than a silence, for one this table
 * does not know.
 *
 * That failure is the point of being handed what is on disk at all: a route added tomorrow is
 * driven by whoever calls this because it arrived, rather than because somebody remembered it.
 */
export function howTheseRoutesAreDriven(
  answered: { method: string; route: string }[],
): DrivenRoute[] {
  const driven: DrivenRoute[] = []
  const unknown: string[] = []

  for (const { method, route } of answered) {
    const known = HOW_EVERY_ROUTE_IS_DRIVEN.find(
      (one) => one.path === route && one.method === method,
    )

    if (known) driven.push(known)
    else unknown.push(`${method} ${route}`)
  }

  if (unknown.length) {
    throw new Error(
      `the application answers these and nothing here says how to drive them: ${unknown.join(', ')}`,
    )
  }

  return driven
}

/** The same, for every method of every route the application actually has on disk. */
export const howEveryRouteOnDiskIsDriven = async (): Promise<DrivenRoute[]> =>
  howTheseRoutesAreDriven(await methodsAnsweredOnDisk())
