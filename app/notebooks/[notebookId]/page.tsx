import { notFound } from 'next/navigation'
import {
  getConversationInNotebookOwnedBy,
  getNotebookOwnedBy,
  getSourcesInNotebookOwnedBy,
} from '@/lib/notebooks/notebookStore'
import { AppShell } from '../appShell'
import { requireSignedInUserId } from '../requireSignedInUserId'
import { NotebookPanes } from './notebookPanes'

export default async function NotebookPage({
  params,
}: {
  params: Promise<{ notebookId: string }>
}) {
  const ownerId = await requireSignedInUserId()
  const { notebookId } = await params
  const notebook = await getNotebookOwnedBy(ownerId, notebookId)

  // Somebody else's notebook is not there, exactly as a notebook nobody has ever created is not
  // there. Refusing it instead would answer the one question holding the id was meant to ask.
  if (!notebook) {
    notFound()
  }

  // Read after the notebook rather than beside it: there is nothing to show for a notebook that
  // is not this reader's, and asking for it anyway is a query made on their behalf against a
  // notebook they were about to be told does not exist. The two panes are read together, though,
  // because neither has anything to say about the other.
  const [sources, conversation] = await Promise.all([
    getSourcesInNotebookOwnedBy(ownerId, notebook.id),
    getConversationInNotebookOwnedBy(ownerId, notebook.id),
  ])

  // No list at all means the notebook went between the reads, which leaves nothing to render a
  // pane around - and the reader is told what they would have been told a moment later anyway.
  if (!sources || !conversation) {
    notFound()
  }

  return (
    <AppShell notebook={{ id: notebook.id, title: notebook.title }}>
      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-6 px-6 py-6 md:grid-cols-3">
        <NotebookPanes
          notebookId={notebook.id}
          sources={sources}
          conversation={conversation}
        />
      </main>
    </AppShell>
  )
}
