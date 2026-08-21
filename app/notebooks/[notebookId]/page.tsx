import { notFound } from 'next/navigation'
import { getNotebookOwnedBy, getSourcesInNotebookOwnedBy } from '@/lib/notebooks/notebookStore'
import { AppShell } from '../appShell'
import { requireSignedInUserId } from '../requireSignedInUserId'
import { AddSourceDialog } from './addSourceDialog'
import { SourceList } from './sourceList'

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

  // Read after the notebook rather than beside it: there is nothing to list for a notebook that
  // is not this reader's, and asking for it anyway is a query made on their behalf against a
  // notebook they were about to be told does not exist.
  const sources = await getSourcesInNotebookOwnedBy(ownerId, notebook.id)

  // No list at all means the notebook went between the two reads, which leaves nothing to render
  // a pane around - and the reader is told what they would have been told a moment later anyway.
  if (!sources) {
    notFound()
  }

  return (
    <AppShell notebookTitle={notebook.title}>
      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-6 px-6 py-6 md:grid-cols-3">
        <section aria-labelledby="sources" className="flex flex-col gap-3 md:col-span-1">
          <div className="flex items-center justify-between gap-3">
            <h2 id="sources" className="text-sm font-semibold tracking-tight">
              Sources
            </h2>
            <AddSourceDialog notebookId={notebook.id} />
          </div>
          <SourceList notebookId={notebook.id} sources={sources} />
        </section>
        <section aria-labelledby="conversation" className="flex flex-col gap-3 md:col-span-2">
          <h2 id="conversation" className="text-sm font-semibold tracking-tight">
            Conversation
          </h2>
        </section>
      </main>
    </AppShell>
  )
}
