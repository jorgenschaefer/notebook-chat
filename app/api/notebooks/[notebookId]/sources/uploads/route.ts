import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { addUploadedPdfSourceToNotebook } from '@/lib/sources/addUploadedPdfSourceToNotebook'
import { refuseSourceAddition } from '@/lib/sources/refuseSourceAddition'
import { readUploadedPdfDeclaration } from '@/lib/sources/uploadedPdfSource'

/**
 * The first of the three calls a PDF upload takes: what the browser says it is about to send,
 * answered with the source it will be stored against.
 *
 * This is where a file too large or of the wrong kind is turned away, because the declaration is
 * the only place either can be seen: the route that mints the upload token is handed a pathname
 * and nothing else, and by the time the bytes exist they have already been sent. Nothing is
 * created for a declaration that is refused, so no token can be minted for one either.
 *
 * What comes back is the source's id alone. The browser derives the pathname to upload to from
 * it, which is why no pathname and no Blob URL has to travel in either direction.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ notebookId: string }> },
): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const submitted: unknown = await request.json().catch(() => null)
  const declaration = readUploadedPdfDeclaration(submitted)

  if (!declaration.accepted) {
    return NextResponse.json({ message: declaration.message }, { status: 400 })
  }

  const { notebookId } = await params
  const addition = await addUploadedPdfSourceToNotebook(ownerId, notebookId, declaration.filename)

  if (addition.outcome !== 'added') {
    return refuseSourceAddition(addition)
  }

  // Created rather than accepted: the row exists and nothing has been handed to the queue for it,
  // which is what the two calls after this one are for.
  return NextResponse.json({ sourceId: addition.sourceId }, { status: 201 })
}
