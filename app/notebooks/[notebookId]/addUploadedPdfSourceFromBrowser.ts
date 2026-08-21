import { upload } from '@vercel/blob/client'
import { blobPathnameForSource, UPLOADED_PDF_CONTENT_TYPE } from '@/lib/sources/uploadedPdfSource'
import { readAddedSource, type AddedSource } from './addedSource'

const couldNotUpload = 'The file could not be uploaded. Try again in a moment.'

/** Where a browser asks for the token that lets it write one object, and nothing else. */
const TOKEN_ROUTE = '/api/sources/uploads/token'

/**
 * Uploads a PDF into a notebook, which takes three calls and not one.
 *
 * The file's bytes never touch this application: they go from here to the store directly,
 * because a serverless function caps a request body far below what a PDF may weigh. What that
 * costs is a handshake around them - the source is created first, so that the object has a
 * record that owns it and a pathname derived from that record's id; then the file is written
 * with a token minted for that one pathname; then the application is told it has landed, which
 * is the first moment the server can look at what was actually stored.
 *
 * A file that never lands leaves the source behind in the notebook, waiting, for its owner to
 * delete - which is the price of creating the row before the object, and cheaper than an object
 * no row accounts for.
 */
export async function addUploadedPdfSourceFromBrowser(
  notebookId: string,
  file: File,
  reportProgress: (percentage: number) => void,
): Promise<AddedSource> {
  const created = await createTheSourceFor(notebookId, file)

  if (!created.added) {
    return created
  }

  const { sourceId } = created

  try {
    await upload(blobPathnameForSource(sourceId), file, {
      access: 'private',
      handleUploadUrl: TOKEN_ROUTE,
      // The source the token is to be minted for. The route derives the pathname from it again
      // rather than believing the one sent alongside.
      clientPayload: sourceId,
      contentType: UPLOADED_PDF_CONTENT_TYPE,
      onUploadProgress: ({ percentage }) => reportProgress(percentage),
    })
  } catch {
    return { added: false, message: couldNotUpload }
  }

  return sayTheFileHasLanded(sourceId)
}

/** The row the object will be stored against, created from what the file declares it is. */
async function createTheSourceFor(notebookId: string, file: File): Promise<AddedSource> {
  const response = await fetch(
    `/api/notebooks/${encodeURIComponent(notebookId)}/sources/uploads`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        sizeInBytes: file.size,
        contentType: file.type,
      }),
    },
  ).catch(() => null)

  return readAddedSource(response)
}

/**
 * Says the file has landed, and reports what the server made of what it found there. This is
 * where a file that was named a PDF but is not one is refused, so the answer is a refusal a
 * reader can act on rather than a technicality.
 */
async function sayTheFileHasLanded(sourceId: string): Promise<AddedSource> {
  const response = await fetch(`/api/sources/${encodeURIComponent(sourceId)}/uploaded`, {
    method: 'POST',
  }).catch(() => null)

  return readAddedSource(response, sourceId)
}
