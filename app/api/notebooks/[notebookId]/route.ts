import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { deleteNotebook } from '@/lib/notebooks/deleteNotebook'

/**
 * Deletes one whole notebook: the files stored for its sources, the search index it owns, its
 * sources, its conversation, and the citations on that conversation.
 *
 * The notebook itself is what this route addresses, which is why it sits above the routes for
 * what a notebook holds rather than beside them.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ notebookId: string }> },
): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const { notebookId } = await params
  const deletion = await deleteNotebook(ownerId, notebookId)

  switch (deletion.outcome) {
    // A notebook that is somebody else's is answered exactly as one nobody has ever created:
    // which of the two it was is the one thing holding the id was meant to find out.
    case 'noSuchNotebook':
      return NextResponse.json({ message: 'No such notebook.' }, { status: 404 })

    // Nothing was removed, so asking again is the whole of the recovery - and the notebook is
    // still there to ask about, which is the point of stopping before the row.
    case 'notDeleted':
      return NextResponse.json({ message: deletion.message }, { status: 503 })

    case 'deleted':
      // Nothing to read: what was asked for was the notebook gone, and it is.
      return new NextResponse(null, { status: 204 })
  }
}
