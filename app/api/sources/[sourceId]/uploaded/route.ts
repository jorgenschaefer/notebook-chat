import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { receiveUploadedPdf } from '@/lib/sources/receiveUploadedPdf'

/**
 * The last of the three calls a PDF upload takes: the browser saying the file has landed.
 *
 * The bytes never came through here - they went from the browser to the store directly - so this
 * is where the server first has anything to look at, and it looks before anything is indexed.
 * Said by the browser rather than by the store's own completion callback, because the browser is
 * the one that arrives with a session on it, and every route this application has asks for one.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ sourceId: string }> },
): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const { sourceId } = await params
  const reception = await receiveUploadedPdf(ownerId, sourceId)

  switch (reception.outcome) {
    // A source that is somebody else's is answered exactly as one nobody has ever created:
    // which of the two it was is the one thing holding the id was meant to find out.
    case 'noSuchSource':
      return NextResponse.json({ message: 'No such source.' }, { status: 404 })

    case 'refused':
      return NextResponse.json({ message: reception.message }, { status: 400 })

    case 'received':
      // Accepted rather than created: what was asked for is a source that can be questioned, and
      // that is the queue's to finish long after this answer has been read.
      return new NextResponse(null, { status: 202 })
  }
}
