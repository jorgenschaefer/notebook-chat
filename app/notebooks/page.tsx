import Link from 'next/link'
import { getNotebooksOwnedBy } from '@/lib/notebooks/notebookStore'
import { AppShell } from './appShell'
import { CreateNotebookForm } from './createNotebookForm'
import { DeleteNotebookMenu } from './deleteNotebookMenu'
import { requireSignedInUserId } from './requireSignedInUserId'
import { theNotebooksOwnPage } from './theNotebooksOwnPage'

export default async function NotebooksPage() {
  const ownerId = await requireSignedInUserId()
  const notebooks = await getNotebooksOwnedBy(ownerId)

  return (
    <AppShell>
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-10">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <h1 className="text-2xl font-semibold tracking-tight">Your notebooks</h1>
          {notebooks.length > 0 && (
            <div className="sm:w-72">
              <CreateNotebookForm />
            </div>
          )}
        </header>
        {notebooks.length === 0 ? (
          <FirstNotebookInvitation />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {notebooks.map((notebook) => (
              <NotebookCard
                key={notebook.id}
                id={notebook.id}
                title={notebook.title}
                sourceCount={notebook.sourceCount}
              />
            ))}
          </ul>
        )}
      </main>
    </AppShell>
  )
}

// Handed the fields it shows rather than the whole notebook: nothing else on the record is the
// reader's business, and a card that never holds the rest cannot one day render it.
function NotebookCard({
  id,
  title,
  sourceCount,
}: {
  id: string
  title: string
  sourceCount: number
}) {
  return (
    <li className="flex items-start justify-between gap-1 rounded-lg border">
      {/* The card is the link and the menu sits beside it rather than inside it: a button within
          a link is a press the browser has to guess the meaning of. */}
      <Link
        href={theNotebooksOwnPage(id)}
        className="hover:bg-accent flex flex-1 flex-col gap-1 p-4"
      >
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground text-sm">{howManySources(sourceCount)}</span>
      </Link>
      <div className="p-2">
        <DeleteNotebookMenu notebook={{ id, title }} />
      </div>
    </li>
  )
}

/** A notebook with nothing in it says so, rather than counting to zero at the reader. */
function howManySources(sourceCount: number): string {
  if (sourceCount === 0) return 'No sources yet'

  return sourceCount === 1 ? '1 source' : `${sourceCount} sources`
}

/** What a reader with nothing on their list is shown instead of an empty grid. */
function FirstNotebookInvitation() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 rounded-lg border p-6">
      <p className="text-muted-foreground text-center text-sm">
        A notebook gathers the sources you want to ask questions about - a PDF, or a block of
        pasted text - and answers only from what you put in it. Create one to begin.
      </p>
      <CreateNotebookForm />
    </div>
  )
}
