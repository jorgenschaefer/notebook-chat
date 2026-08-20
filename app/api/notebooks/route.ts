import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { readNotebookTitle } from '@/lib/notebooks/notebookTitle'
import { createNotebookOwnedBy } from '@/lib/notebooks/notebookStore'

export async function POST(request: NextRequest): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const submitted: unknown = await request.json().catch(() => null)

  // A body that is not an object at all was not a request to create a notebook under some title;
  // saying so beats answering it as if a title had merely been left out.
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
    return NextResponse.json({ message: 'Create a notebook with a title.' }, { status: 400 })
  }

  const title = readNotebookTitle((submitted as { title?: unknown }).title)

  if (!title.accepted) {
    return NextResponse.json({ message: title.message }, { status: 400 })
  }

  const notebook = await createNotebookOwnedBy(ownerId, title.title)

  return NextResponse.json({ notebookId: notebook.id }, { status: 201 })
}
