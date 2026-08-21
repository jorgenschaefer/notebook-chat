import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { getSourceTextOwnedBy } from '@/lib/notebooks/notebookStore'

/**
 * The text one source stored, which a reader opening a citation on it is shown the cited passage
 * inside of.
 *
 * Asked for one source at a time rather than sent down with the notebook: a notebook may hold
 * twenty sources of a couple of hundred thousand characters each, and that is not a page. Only a
 * pasted source has any text of its own - a PDF is bytes in a private store and stays there - so
 * asking about one is answered as a source that is not there.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sourceId: string }> },
): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const { sourceId } = await params
  const source = await getSourceTextOwnedBy(ownerId, sourceId)

  // A source that is somebody else's is answered exactly as one nobody has ever created:
  // which of the two it was is the one thing holding the id was meant to find out.
  if (!source) {
    return NextResponse.json({ message: 'No such source.' }, { status: 404 })
  }

  return NextResponse.json({ source })
}
