import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { getSourcesInNotebookOwnedBy } from '@/lib/notebooks/notebookStore'
import { addPastedTextSourceToNotebook } from '@/lib/sources/addPastedTextSourceToNotebook'
import { readPastedTextSource } from '@/lib/sources/pastedTextSource'
import { refuseSourceAddition } from '@/lib/sources/refuseSourceAddition'

/**
 * How far each source in one notebook has got, which a reader watching them arrive asks for
 * again every couple of seconds until there is nothing left to wait for.
 *
 * Answered with the list a reader is shown and nothing more of the sources than that.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ notebookId: string }> },
): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const { notebookId } = await params
  const sources = await getSourcesInNotebookOwnedBy(ownerId, notebookId)

  // A notebook that is somebody else's is answered exactly as one nobody has ever created:
  // which of the two it was is the one thing holding the id was meant to find out.
  if (!sources) {
    return NextResponse.json({ message: 'No such notebook.' }, { status: 404 })
  }

  return NextResponse.json({ sources })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ notebookId: string }> },
): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const submitted: unknown = await request.json().catch(() => null)
  const pasted = readPastedTextSource(submitted)

  if (!pasted.accepted) {
    return NextResponse.json({ message: pasted.message }, { status: 400 })
  }

  const { notebookId } = await params
  const addition = await addPastedTextSourceToNotebook(ownerId, notebookId, pasted.source)

  if (addition.outcome !== 'added') {
    return refuseSourceAddition(addition)
  }

  // Accepted rather than created: what was asked for is a source that can be questioned, and
  // that is the queue's to finish long after this answer has been read.
  return NextResponse.json({ sourceId: addition.sourceId }, { status: 202 })
}
