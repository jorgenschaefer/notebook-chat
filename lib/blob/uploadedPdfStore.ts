/**
 * @file The thin edge over Vercel Blob, and the only module that touches the SDK. Nothing here
 * hands out a URL: an object is named by its pathname on the way in and read back by the same
 * pathname on the way out, and the bytes only ever move between this server and the store. What
 * the browser gets is a token that may write one object and read none, minted here and nowhere
 * else. That the objects are unreadable without it is the store's own doing - its access mode is
 * fixed as private when it is created, which is a step in `CLOUD_SETUP.md` and not a call here.
 *
 * Left untested, as the edges over a third party are: everything with a decision in it - which
 * pathname may be written, and what the bytes turn out to be - sits in front of this file.
 */
import { del, get } from '@vercel/blob'
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { UPLOADED_PDF_CONTENT_TYPE } from '@/lib/sources/uploadedPdfSource'

/**
 * What an upload token permits. Two of its fields are typed as the one value they may hold - and
 * both are the store's own default, said out loud because this application depends on them.
 *
 * `addRandomSuffix`: the pathname is the one a source's row carries and is how the object is
 * found again, so a suffix the store chose would leave the file somewhere nobody looks.
 *
 * `allowOverwrite`: the object at a pathname is read once, judged once, and indexed from what
 * was judged. A token that could write over it is a token that could replace a file the server
 * has already found to be a PDF with one it has never seen.
 */
export interface PermittedUpload {
  maximumSizeInBytes: number
  allowedContentTypes: string[]
  addRandomSuffix: false
  allowOverwrite: false
}

/** What the store answers a browser that asked to write one object: a token, and nothing else. */
export type MintedUploadToken = Extract<
  Awaited<ReturnType<typeof handleUpload>>,
  { type: 'blob.generate-client-token' }
>

/**
 * Mints the token a browser writes one object with, for the pathname that browser asked about
 * and under the terms it is handed - which whoever calls this has already decided the asker may
 * have.
 *
 * The upload's own completion callback is deliberately not registered: the browser says when the
 * file has landed, on a route that knows who is asking, rather than an unauthenticated webhook
 * saying it on the browser's behalf.
 */
export async function mintUploadTokenForStoredPdf(
  request: Request,
  askedFor: unknown,
  permitted: PermittedUpload,
): Promise<MintedUploadToken> {
  // Asserted rather than parsed, and the only assertion of its kind here: the body arrived from
  // a browser, and what shape it has to be is the store's own business. Whoever calls this has
  // already read out of it the two things this application judges, and the store refuses the
  // rest for itself - loudly, which is why the caller answers for a failure rather than ignoring
  // one.
  const minted = await handleUpload({
    request,
    body: askedFor as HandleUploadBody,
    onBeforeGenerateToken: async () => permitted,
  })

  // The same call answers for the store's completion callback, which this application never
  // registers. A body asking about one is therefore not a request to mint anything, and saying
  // so beats answering it with something that carries no token.
  if (minted.type !== 'blob.generate-client-token') {
    throw new Error('the store was asked for something other than an upload token')
  }

  return minted
}

/**
 * The first bytes of a stored object, or nothing at all when nothing is stored under that
 * pathname - which is what an abandoned upload leaves behind.
 *
 * Asked for as a range so that judging a 20 MB file by its first few bytes costs those bytes,
 * and read past the cache because the object was written moments ago by somebody now waiting.
 */
export async function readLeadingBytesOfStoredPdf(
  pathname: string,
  howMany: number,
): Promise<Uint8Array | null> {
  const stored = await get(pathname, {
    access: 'private',
    useCache: false,
    headers: { range: `bytes=0-${howMany - 1}` },
  })

  if (!stored) {
    return null
  }

  return new Uint8Array(await new Response(stored.stream).arrayBuffer())
}

/** A stored object whole, which is what is sent to be indexed - or nothing when there is none. */
export async function readStoredPdf(pathname: string): Promise<Blob | null> {
  const stored = await get(pathname, { access: 'private', useCache: false })

  if (!stored) {
    return null
  }

  return new Blob([await new Response(stored.stream).arrayBuffer()], {
    type: UPLOADED_PDF_CONTENT_TYPE,
  })
}

/** Removes a stored object. A pathname with nothing behind it is already in the state asked for. */
export async function deleteStoredPdf(pathname: string): Promise<void> {
  await del(pathname)
}
