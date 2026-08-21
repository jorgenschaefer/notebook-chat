'use client'

import { useEffect, useRef, useState } from 'react'
import type { ListedSource, SourceStatus } from '@/lib/notebooks/notebookStore'
import { isStillOnItsWay } from '@/lib/sources/sourceStatus'
import { ConfirmDialog } from '../confirmDialog'
import { OverflowMenu } from '../overflowMenu'
import { deleteSourceFromBrowser } from './deleteSourceFromBrowser'

/** What a notebook holds, as far as the pane around it last knew. */
export function SourceList({
  sources,
  onSourceDeleted,
}: {
  sources: ListedSource[]
  /** One source is gone from the notebook, so whoever holds the list takes it off. */
  onSourceDeleted: (sourceId: string) => void
}) {
  const [beingConfirmed, setBeingConfirmed] = useState<ListedSource | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // Which deletion the dialog on the screen is waiting on. Nothing calls back a request that is
  // already out, so one the reader has left behind is told apart from the current one by this
  // rather than acted on when it lands.
  const deletionsBegun = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  // Whether the reader still has to be put down somewhere. The menu they pressed in went with
  // the row it hung off, and a dialog closing hands focus back to whatever opened it - so the
  // browser is handed an element that is no longer on the page and leaves them at the top of the
  // document.
  //
  // Done once the list without that source has been rendered, rather than the moment the server
  // answers: the dialog closes in an effect of its own, and a child's effects run before its
  // parent's, so focus moved any earlier is focus the closing dialog takes away again.
  const movingOnFromADeletion = useRef(false)

  useEffect(() => {
    if (!movingOnFromADeletion.current) return

    movingOnFromADeletion.current = false
    list.current?.focus()
  }, [sources])

  async function deleteIt(source: ListedSource) {
    const thisDeletion = (deletionsBegun.current += 1)

    setDeleting(true)
    setRefusal(null)

    const deletion = await deleteSourceFromBrowser(source.id)

    // The source is gone whoever stayed to watch it go, so it leaves the list either way: what a
    // reader sees is what the notebook holds, and it no longer holds this.
    if (deletion.deleted) {
      onSourceDeleted(source.id)
    }

    // A deletion the reader left behind: whatever it has to say about itself belongs to a dialog
    // that is no longer the one in front of them.
    if (thisDeletion !== deletionsBegun.current) {
      return
    }

    setDeleting(false)

    // The dialog is left open on what went wrong, so the reader reads it where they pressed and
    // can press again without finding their way back through the menu.
    if (!deletion.deleted) {
      setRefusal(deletion.message)
      return
    }

    stopConfirmingTheDeletion()
    movingOnFromADeletion.current = true
  }

  /**
   * The dialog is gone, however it went - the way out, Escape, or the deletion it asked for
   * having happened. Whatever is still out is left behind here, so that it neither writes its
   * refusal into the next dialog nor greets it already working.
   */
  function stopConfirmingTheDeletion(): void {
    deletionsBegun.current += 1
    setDeleting(false)
    setRefusal(null)
    setBeingConfirmed(null)
  }

  // Whatever is in it is spoken as it changes rather than only shown: a source arriving is a
  // change nobody asked for at the moment it happens. The region wraps the empty state too, so
  // that it is already in place when the first source arrives - one introduced along with what
  // it holds announces nothing.
  return (
    // Reachable by a focus this pane moves, though never by tabbing to it: it is where a reader
    // is put down after the row they were standing on is deleted.
    <div ref={list} tabIndex={-1} aria-live="polite">
      {sources.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
          Paste in some text, and this notebook will answer questions from it.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sources.map((source) => (
            <SourceOnTheList
              key={source.id}
              source={source}
              onDelete={() => setBeingConfirmed(source)}
            />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={beingConfirmed !== null}
        title="Delete this source?"
        whatWillBeRemoved={`“${beingConfirmed?.title ?? ''}” will be taken out of this notebook and out of the search index behind it, so no later answer is drawn from it. Answers already given keep the passages they quoted, marked as resting on a source that is gone.`}
        confirmLabel="Delete source"
        confirming={deleting}
        refusal={refusal}
        onConfirm={() => beingConfirmed && deleteIt(beingConfirmed)}
        onClose={stopConfirmingTheDeletion}
      />
    </div>
  )
}

/** One source on the list: what it is called, how far it has got, and what can be done to it. */
function SourceOnTheList({ source, onDelete }: { source: ListedSource; onDelete: () => void }) {
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-sm font-medium">{source.title}</span>
        <div className="flex shrink-0 items-center gap-2">
          <HowFarItHasGot status={source.status} />
          {/* Deleting is all there is to do to a source: it is not renamed, not reordered and
              not edited, so the menu holds the one item. */}
          <OverflowMenu
            // Named by the source it acts on: a notebook holds twenty of these, and a reader
            // meeting them one at a time would otherwise be offered twenty identical buttons.
            label={`Source actions for “${source.title}”`}
            actions={[{ label: 'Delete source', choose: onDelete }]}
          />
        </div>
      </div>
      {/* Only a source that was given up on carries a reason, and it is the whole of what its
          owner has to go on: there is no retry, so what is left to decide is whether to add it
          again. */}
      {source.errorMessage && <p className="text-destructive text-xs">{source.errorMessage}</p>}
    </li>
  )
}

/**
 * A turning spinner while a source is on its way in, a quiet check once it has arrived, and the
 * word beside either - with the reason underneath for one that failed.
 */
function HowFarItHasGot({ status }: { status: SourceStatus }) {
  return (
    <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs">
      {isStillOnItsWay(status) && (
        <span
          aria-hidden
          className="border-muted-foreground/30 border-t-muted-foreground size-3 shrink-0 animate-spin rounded-full border-2"
        />
      )}
      {status === 'READY' && <span aria-hidden>✓</span>}
      {HOW_FAR_IT_HAS_GOT[status]}
    </span>
  )
}

/** Where a source has got to, said in a word. */
const HOW_FAR_IT_HAS_GOT: Record<SourceStatus, string> = {
  PENDING: 'Waiting',
  INDEXING: 'Indexing',
  READY: 'Ready',
  FAILED: 'Failed',
}
