import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { issueSession } from '@/lib/auth/session'
import {
  mintUploadTokenForStoredPdf,
  readLeadingBytesOfStoredPdf,
} from '@/lib/blob/uploadedPdfStore'
import { generateGroundedAnswer } from '@/lib/gemini/groundedAnswer'
import {
  claimFileSearchStoreForNotebook,
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  getSourceToIngestOwnedBy,
  recordSourceIndexed,
} from '@/lib/notebooks/notebookStore'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'
import { importModuleOnDisk } from './projectFiles'
import { everythingSearchableIn, methodsAnsweredOnDisk, type RouteHandler } from './routeHandlers'
import {
  HOW_EVERY_ROUTE_IS_DRIVEN,
  howEveryRouteOnDiskIsDriven,
  type TheRecordsARouteAddresses,
} from './routeRequests'
import {
  createTestAccount,
  emailOfTestAccount,
  removeTestAccounts,
  TEST_ACCOUNT_PASSWORD,
} from './testAccounts'

// The edges that leave this process: the store the file is written to and read back from, the
// queue the source is handed to, the search index it is put in, and the model that answers from
// it. Every one of them is stood in for, so that driving every route the application has costs
// nothing outside it and answers the same way twice.
vi.mock('@/lib/blob/uploadedPdfStore', () => ({
  mintUploadTokenForStoredPdf: vi.fn(),
  readLeadingBytesOfStoredPdf: vi.fn(),
  deleteStoredPdf: vi.fn(),
}))
vi.mock('@/lib/ingestion/ingestionQueue', () => ({ publishSourceForIngestion: vi.fn() }))
vi.mock('@/lib/gemini/fileSearchStore', () => ({
  createFileSearchStore: vi.fn(),
  deleteFileSearchStore: vi.fn(),
  uploadDocumentToFileSearchStore: vi.fn(),
  findDocumentsDisplayedAs: vi.fn(async () => []),
  deleteDocumentFromFileSearchStore: vi.fn(),
}))
vi.mock('@/lib/gemini/groundedAnswer', () => ({ generateGroundedAnswer: vi.fn() }))

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@blob-privacy-test.invalid'

/** What a Blob URL looks like, whatever store it names - the shape a leak would take. */
const A_BLOB_URL = /blob\.vercel-storage\.com|[a-z0-9]+\.public\.blob/i

/**
 * What the pathname of a stored file looks like. Matched on the prefix every derived pathname
 * starts with rather than on one id, so an answer carrying any source's pathname is caught and
 * not only the one this walk stored. Nothing in it may be a space or a quote, because a pathname
 * has neither: what is searched is every header and then the body, and a pattern allowed to run
 * over the newline between two headers would read a leak out of two lines that each carry none.
 */
const A_STORED_PATHNAME = /sources\/[^\s"']+\.pdf/

/** The routes no browser can reach, which therefore answer nobody a session belongs to. */
const ROUTES_A_BROWSER_CANNOT_REACH = HOW_EVERY_ROUTE_IS_DRIVEN.filter(
  (route) => route.addresses === 'a delivery from the queue',
).map((route) => `${route.method} ${route.path}`)

/** The route whose answer names a source twice over: once as a turn, once as what grounded it. */
const THE_CHAT_ROUTE = 'POST app/api/notebooks/[notebookId]/chat/route.ts'

// The token the mint route hands back is not a leak and is not searched for as one: a write
// token reaching the browser is how a client upload works at all, and C-14's own text says so.
// What the answer carrying it may not do is name the object beside it, in a form anything could
// read the file's place off - which is what the two searches below are.

/** What the model is made to answer, which a citation on that answer quotes back. */
const THE_ANSWER_THE_MODEL_GIVES = 'They were laid in courses of tufa.'

/** What one method of one route answered, read the way a browser would read it. */
interface AnAnswer {
  driven: string
  status: number
  readable: string
  records: TheRecordsARouteAddresses
}

let owner = ''
let answers: AnAnswer[] = []

/** An answer as the model returns one, said to have been grounded in one source of a notebook. */
const anAnswerGroundedIn = (sourceId: string) => ({
  text: THE_ANSWER_THE_MODEL_GIVES,
  groundings: [
    {
      documentDisplayName: sourceId,
      citedText: THE_ANSWER_THE_MODEL_GIVES,
      pageNumber: 4,
      startIndex: 0,
      endIndex: THE_ANSWER_THE_MODEL_GIVES.length,
    },
  ],
})

/**
 * A notebook of the owner's carrying everything a route can be driven against: two sources with
 * a file stored for each, a search store claimed for the notebook and a source indexed in it -
 * which together are what make each route answer rather than refuse.
 *
 * Both sources carry a stored file, including the one with a body to be read back, because a
 * search finds only what the records it is driven against have to give away: a route answering
 * about a source that is stored nowhere would answer `null` where the pathname would have been,
 * and the search over that answer would hold of nothing.
 *
 * Made afresh for every drive, because the routes are not all readers: one deletes the notebook,
 * one deletes the source, and one revokes the session. A walk sharing one fixture would drive
 * whatever came after them against records that were no longer there, and read a refusal.
 */
async function aNotebookHoldingAStoredPdf(): Promise<TheRecordsARouteAddresses> {
  const notebook = await createNotebookOwnedBy(owner, 'Roman aqueducts')

  const awaitingItsUpload = await createSourceInNotebookOwnedBy(owner, notebook.id, {
    title: 'aqueducts.pdf',
    kind: 'PDF',
  })
  const readable = await createSourceInNotebookOwnedBy(owner, notebook.id, {
    title: 'aqueduct-notes.pdf',
    kind: 'PDF',
    textBody: 'The arches of the Aqua Claudia were laid in courses of tufa.',
  })

  if (!awaitingItsUpload.created || !readable.created) {
    throw new Error('the owner could not be given the sources every route is driven against')
  }

  const storeName = await claimFileSearchStoreForNotebook(
    owner,
    notebook.id,
    'fileSearchStores/a-store-of-their-own',
  )
  await recordSourceIndexed(owner, readable.source.id, `${storeName}/documents/an-indexed-source`)

  return {
    notebookId: notebook.id,
    sourceId: awaitingItsUpload.source.id,
    textSourceId: readable.source.id,
  }
}

/**
 * What the application answers its owner, on every method of every route it has.
 *
 * Every route rather than the four the upload handshake happens to take: the answer that gives a
 * stored file away is the one nobody thought to look at, so what is scanned is read off disk and
 * a route this walk cannot drive fails it rather than being passed over.
 */
async function everythingTheApplicationAnswers(): Promise<AnAnswer[]> {
  const driven: AnAnswer[] = []

  for (const route of await howEveryRouteOnDiskIsDriven()) {
    const records = await aNotebookHoldingAStoredPdf()

    // What the model is made to ground its answer in has to be a source of the notebook about to
    // be asked, or the answer comes back citing nothing and the citations on it are read for a
    // source that was never named there.
    vi.mocked(generateGroundedAnswer).mockResolvedValue(anAnswerGroundedIn(records.textSourceId))

    const caller = {
      // A session of its own for each drive, because one of the routes signs the caller out.
      session: await issueSession(owner),
      email: emailOfTestAccount('owner', testDomain),
      password: TEST_ACCOUNT_PASSWORD,
    }

    const handlers = await importModuleOnDisk(route.path)
    const handle = handlers[route.method] as RouteHandler
    const answered = await handle(route.requestBy(caller, records), {
      params: Promise.resolve(route.routeParametersFrom?.(records) ?? {}),
    })

    driven.push({
      driven: `${route.method} ${route.path}`,
      status: answered.status,
      readable: await everythingSearchableIn(answered),
      records,
    })
  }

  return driven
}

// One walk, read several ways: what was driven, what came back, and what any of it gave away.
beforeAll(async () => {
  vi.mocked(mintUploadTokenForStoredPdf).mockResolvedValue({
    type: 'blob.generate-client-token',
    clientToken: 'vercel_blob_client_a_token_for_one_object',
  })
  vi.mocked(readLeadingBytesOfStoredPdf).mockResolvedValue(
    new Uint8Array(Buffer.from('%PDF-', 'latin1')),
  )
  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  answers = await everythingTheApplicationAnswers()
}, 60_000)

afterAll(async () => {
  await removeTestAccounts(testDomain)
})

describe('what the application answers a browser about a stored PDF', () => {
  it('is read on every method of every route on disk, none of them skipped in silence', async () => {
    // What this holds the walk to is dropping none of what it set out to drive. That what it set
    // out to drive is everything on disk is held elsewhere: the walk is handed the routes only
    // once every one of them has been matched to an entry saying how to drive it.
    const onDisk = (await methodsAnsweredOnDisk()).map(({ method, route }) => `${method} ${route}`)

    expect(answers.map(({ driven }) => driven).toSorted()).toEqual(onDisk.toSorted())
  })

  it('answered the owner rather than refusing, on every route a browser can reach', () => {
    // Named one by one rather than counted: a route that begins refusing is a route whose answer
    // is a message about a refusal, and every search below would hold of it and prove nothing.
    const refused = answers.filter(({ status }) => status >= 400).map(({ driven }) => driven)

    expect(refused.toSorted()).toEqual(ROUTES_A_BROWSER_CANNOT_REACH.toSorted())
  })

  it('was driven against sources that really are stored, without which no pathname could appear', async () => {
    const records = await aNotebookHoldingAStoredPdf()
    const stored = await Promise.all(
      [records.sourceId, records.textSourceId].map((id) => getSourceToIngestOwnedBy(owner, id)),
    )

    expect(stored.map((source) => source?.blobPathname)).toEqual([
      blobPathnameForSource(records.sourceId),
      blobPathnameForSource(records.textSourceId),
    ])
  })

  it('read answers that really do name the records they were driven against', () => {
    // The three routes that answer about a record somebody already has, rather than making one
    // or answering nothing at all. The chat route is among them by way of its citations, which
    // is the second place an answer names a source.
    //
    // Named one by one rather than counted: a route that starts answering thin - an empty list,
    // a turn without the citation on it - is a route still being read and no longer carrying
    // anything to be found in it, which is this file's own failure mode one level up.
    const naming = answers
      .filter(({ readable, records }) => Object.values(records).some((id) => readable.includes(id)))
      .map(({ driven }) => driven)

    expect(naming.toSorted()).toEqual(
      [
        'GET app/api/notebooks/[notebookId]/sources/route.ts',
        'GET app/api/sources/[sourceId]/text/route.ts',
        THE_CHAT_ROUTE,
      ].toSorted(),
    )
  })

  it('never carries the pathname the file is stored at, which the browser works out itself', () => {
    for (const { driven, readable } of answers) {
      expect(readable, driven).not.toMatch(A_STORED_PATHNAME)
    }
  })

  it('never carries a Blob URL, which would be a readable copy of the file', () => {
    for (const { driven, readable } of answers) {
      expect(readable, driven).not.toMatch(A_BLOB_URL)
    }
  })
})

describe('the reading of an answer that the searches above are made on', () => {
  it('would catch either in the body, without which those searches prove nothing', async () => {
    const readable = await everythingSearchableIn(
      Response.json({
        url: 'https://store123.public.blob.vercel-storage.com/sources/a-source.pdf',
        pathname: blobPathnameForSource('a-source'),
      }),
    )

    expect(readable).toMatch(A_STORED_PATHNAME)
    expect(readable).toMatch(A_BLOB_URL)
  })

  it('would catch either in a header, which a body scan alone would read straight past', async () => {
    const readable = await everythingSearchableIn(
      new Response(null, {
        headers: {
          'x-stored-at': blobPathnameForSource('a-source'),
          location: 'https://store123.public.blob.vercel-storage.com/sources/a-source.pdf',
        },
      }),
    )

    expect(readable).toMatch(A_STORED_PATHNAME)
    expect(readable).toMatch(A_BLOB_URL)
  })

  it('would catch a pathname escaped into a URL, which is how one would be handed out', async () => {
    const readable = await everythingSearchableIn(
      Response.json({
        downloadHref: `/api/files?path=${encodeURIComponent(blobPathnameForSource('a-source'))}`,
      }),
    )

    expect(readable).toMatch(A_STORED_PATHNAME)
  })

  it('would catch one beside a stray per-cent, which is no escape and no reason to stop', async () => {
    const readable = await everythingSearchableIn(
      Response.json({
        note: '100% done',
        downloadHref: `/api/files?path=${encodeURIComponent(blobPathnameForSource('a-source'))}`,
      }),
    )

    expect(readable).toMatch(A_STORED_PATHNAME)
  })

  it('reads no leak out of two headers that each carry none', async () => {
    const readable = await everythingSearchableIn(
      new Response(null, {
        headers: { 'x-listed': '/api/notebooks/a-notebook/sources/', 'x-titled': 'aqueducts.pdf' },
      }),
    )

    expect(readable).not.toMatch(A_STORED_PATHNAME)
  })
})
