'use client'

import type { ConversationTurn, ListedSource } from '@/lib/notebooks/notebookStore'
import { AddSourceDialog } from './addSourceDialog'
import { Conversation } from './conversation'
import { SourceList } from './sourceList'
import { useSourcesInNotebook } from './useSourcesInNotebook'

/**
 * The two panes a notebook is read in: its sources on one side, its conversation on the other.
 *
 * They are here together because one watch of the notebook's sources answers both of them. The
 * list shows how far each source has got, and the composer is only open once one of them is
 * ready to be questioned - so a reader who has just watched their first source settle can ask
 * something of it, rather than being left with a dead composer until they reload the page. The
 * same holds the other way: deleting the last ready source shuts the composer where it stands.
 */
export function NotebookPanes({
  notebookId,
  sources,
  conversation,
}: {
  notebookId: string
  sources: ListedSource[]
  conversation: ConversationTurn[]
}) {
  const { sources: shown, forgetDeletedSource } = useSourcesInNotebook(notebookId, sources)

  return (
    <>
      <section aria-labelledby="sources" className="flex flex-col gap-3 md:col-span-1">
        <div className="flex items-center justify-between gap-3">
          <h2 id="sources" className="text-sm font-semibold tracking-tight">
            Sources
          </h2>
          <AddSourceDialog notebookId={notebookId} />
        </div>
        <SourceList sources={shown} onSourceDeleted={forgetDeletedSource} />
      </section>
      <section
        aria-labelledby="conversation"
        className="flex min-h-0 flex-col gap-3 md:col-span-2"
      >
        <Conversation
          notebookId={notebookId}
          conversation={conversation}
          questionable={shown.some(({ status }) => status === 'READY')}
        />
      </section>
    </>
  )
}
