import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { clearConversationInNotebookOwnedBy } from '@/lib/notebooks/notebookStore'

/**
 * Clears one notebook's conversation: every turn of it, and every citation hanging off those
 * turns, in one write. The notebook's sources are untouched, which is the point of clearing
 * rather than starting a notebook again - the same sources answer the next question.
 *
 * The only removal a message has. Nothing edits a turn or takes one out of the middle, so there
 * is no route addressing a message of its own for either.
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
  const cleared = await clearConversationInNotebookOwnedBy(ownerId, notebookId)

  // A notebook that is somebody else's is answered exactly as one nobody has ever created:
  // which of the two it was is the one thing holding the id was meant to find out.
  if (!cleared) {
    return NextResponse.json({ message: 'No such notebook.' }, { status: 404 })
  }

  // Nothing to read: what was asked for was the conversation gone, and it is.
  return new NextResponse(null, { status: 204 })
}
