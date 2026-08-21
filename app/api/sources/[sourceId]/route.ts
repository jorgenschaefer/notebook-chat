import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { deleteSourceFromNotebook } from '@/lib/sources/deleteSourceFromNotebook'

/**
 * Deletes one source: what the search index holds of it, the file stored for it, and its row.
 *
 * Addressed by the source alone rather than through the notebook holding it, as everything else
 * about a single source is: the id is the whole of what names one, and which notebook it belongs
 * to is read from the row rather than taken from whoever is asking.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ sourceId: string }> },
): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const { sourceId } = await params
  const deletion = await deleteSourceFromNotebook(ownerId, sourceId)

  switch (deletion.outcome) {
    // A source that is somebody else's is answered exactly as one nobody has ever added:
    // which of the two it was is the one thing holding the id was meant to find out.
    case 'noSuchSource':
      return NextResponse.json({ message: 'No such source.' }, { status: 404 })

    // Nothing was removed, so asking again is the whole of the recovery - and the source is
    // still there to ask about, which is the point of stopping before the row.
    case 'notDeleted':
      return NextResponse.json({ message: deletion.message }, { status: 503 })

    case 'deleted':
      // Nothing to read: what was asked for was the source gone, and it is.
      return new NextResponse(null, { status: 204 })
  }
}
