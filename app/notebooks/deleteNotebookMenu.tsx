'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { ConfirmDialog } from './confirmDialog'
import { deleteNotebookFromBrowser } from './deleteNotebookFromBrowser'
import { OverflowMenu } from './overflowMenu'

/**
 * What can be done to one whole notebook, which is deleting it - offered wherever a notebook is
 * named, on its card in the list and beside its title while it is open.
 *
 * A reader whose notebook is gone is put on the list of notebooks whichever of the two they
 * pressed in. On the list that is where they already are and the cards are rendered afresh
 * without this one; on the notebook itself it is the only place left to be, the page they were
 * reading having nothing behind it any more.
 */
export function DeleteNotebookMenu({ notebook }: { notebook: { id: string; title: string } }) {
  const router = useRouter()
  const [beingConfirmed, setBeingConfirmed] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // Which deletion the dialog on the screen is waiting on. Nothing calls back a request that is
  // already out, so one the reader has left behind is told apart from the current one by this
  // rather than acted on when it lands.
  const deletionsBegun = useRef(0)

  async function deleteIt() {
    const thisDeletion = (deletionsBegun.current += 1)

    setDeleting(true)
    setRefusal(null)

    const deletion = await deleteNotebookFromBrowser(notebook.id)

    // The notebook is gone whoever stayed to watch it go, so the reader is taken off it either
    // way: what is on the screen is a notebook that no longer exists.
    if (deletion.deleted) {
      // Replaced rather than pushed, so that the notebook that has just gone is not somewhere
      // Back returns to - and so that a reader deleting from the list stays where they are.
      router.replace('/notebooks')
      // The list is rendered on the server for whoever the cookie names, so the cached render
      // holding this notebook goes with it.
      router.refresh()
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
    setBeingConfirmed(false)
  }

  return (
    <>
      {/* Deleting is all there is to do to a notebook as a whole: it is not renamed, not
          archived and not shared, so the menu holds the one item. */}
      <OverflowMenu
        // Named by the notebook it acts on: a list holds one of these per card, and a reader
        // meeting them one at a time would otherwise be offered a row of identical buttons.
        label={`Notebook actions for “${notebook.title}”`}
        actions={[{ label: 'Delete notebook', choose: () => setBeingConfirmed(true) }]}
      />
      <ConfirmDialog
        open={beingConfirmed}
        title="Delete this notebook?"
        whatWillBeRemoved={`“${notebook.title}” will be deleted along with everything in it: its sources, the files uploaded to it, its conversation, and the citations on that conversation. Nothing of it can be brought back.`}
        confirmLabel="Delete notebook"
        confirming={deleting}
        refusal={refusal}
        onConfirm={deleteIt}
        onClose={stopConfirmingTheDeletion}
      />
    </>
  )
}
