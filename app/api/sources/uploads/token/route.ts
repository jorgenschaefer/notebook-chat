import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import {
  mintUploadTokenForStoredPdf,
  type MintedUploadToken,
  type PermittedUpload,
} from '@/lib/blob/uploadedPdfStore'
import { getSourceAwaitingItsUploadOwnedBy } from '@/lib/notebooks/notebookStore'
import {
  MAXIMUM_UPLOADED_PDF_BYTES,
  UPLOADED_PDF_CONTENT_TYPE,
} from '@/lib/sources/uploadedPdfSource'

/**
 * What a minted token may do, which is write one PDF of a bounded size to one pathname and
 * nothing else. The store enforces this a second time, on the far side of the browser, after the
 * declared size and type have already been judged where they arrived.
 *
 * The last two are what the store would do anyway; they are stated because this application
 * depends on both, and a default it never wrote down is a default it never chose.
 */
const PERMITTED_UPLOAD: PermittedUpload = {
  maximumSizeInBytes: MAXIMUM_UPLOADED_PDF_BYTES,
  allowedContentTypes: [UPLOADED_PDF_CONTENT_TYPE],
  addRandomSuffix: false,
  allowOverwrite: false,
}

/**
 * The second of the three calls a PDF upload takes: the token the browser writes the file with.
 *
 * Both the pathname to be written and the source it is said to belong to arrive with the
 * request, so neither is believed: the source is read as this user's and still waiting for a
 * file, and the pathname is checked against the one that source is stored at. Anything else - somebody else's source, a
 * source whose file has already landed, a pathname of the asker's own invention - is answered as
 * a source that is not there, and nothing is minted for it.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const askedFor: unknown = await request.json().catch(() => null)
  const { payload } = (askedFor ?? {}) as {
    payload?: { pathname?: unknown; clientPayload?: unknown }
  }
  const sourceId = typeof payload?.clientPayload === 'string' ? payload.clientPayload : null
  const source = sourceId ? await getSourceAwaitingItsUploadOwnedBy(ownerId, sourceId) : null

  // Taken from the row rather than from the request: the pathname arrived with the request and
  // is a claim until the source it names turns out to be stored at exactly that pathname. The
  // row is what everything afterwards reads the object back by, so the row is what decides.
  if (!source || source.blobPathname !== payload?.pathname) {
    return NextResponse.json({ message: 'No such source.' }, { status: 404 })
  }

  // The one route that hands a request body to somebody else's code, which throws on a shape it
  // does not recognise rather than answering about it. Every other route reads its own body and
  // has nothing here to catch.
  let minted: MintedUploadToken

  try {
    minted = await mintUploadTokenForStoredPdf(request, askedFor, PERMITTED_UPLOAD)
  } catch (refusal) {
    // Something that was not a request to mint a token, or a store that would not mint one. The
    // reader is told the upload cannot start; what went wrong is written where an operator looks.
    console.error('a client upload token could not be minted', refusal)

    return NextResponse.json({ message: 'This upload could not be started.' }, { status: 400 })
  }

  return NextResponse.json(minted)
}
