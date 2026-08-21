'use client'

import { useRouter } from 'next/navigation'
import { ConfirmDialog } from './confirmDialog'
import { deleteNotebookFromBrowser } from './deleteNotebookFromBrowser'
import { OverflowMenu } from './overflowMenu'
import { useConfirmedRemoval } from './useConfirmedRemoval'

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
  const deletingTheNotebook = useConfirmedRemoval({
    async remove({ id }: { id: string }) {
      const deletion = await deleteNotebookFromBrowser(id)

      if (!deletion.deleted) {
        return { removed: false, message: deletion.message }
      }

      // The notebook is gone whoever stayed to watch it go, so the reader is taken off it either
      // way: what is on the screen is a notebook that no longer exists.
      //
      // Replaced rather than pushed, so that the notebook that has just gone is not somewhere
      // Back returns to - and so that a reader deleting from the list stays where they are.
      router.replace('/notebooks')
      // The list is rendered on the server for whoever the cookie names, so the cached render
      // holding this notebook goes with it.
      router.refresh()

      return { removed: true }
    },
  })

  return (
    <>
      {/* Deleting is all there is to do to a notebook as a whole: it is not renamed, not
          archived and not shared, so the menu holds the one item. */}
      <OverflowMenu
        // Named by the notebook it acts on: a list holds one of these per card, and a reader
        // meeting them one at a time would otherwise be offered a row of identical buttons.
        label={`Notebook actions for “${notebook.title}”`}
        actions={[
          { label: 'Delete notebook', choose: () => deletingTheNotebook.startConfirming(notebook) },
        ]}
      />
      <ConfirmDialog
        open={deletingTheNotebook.beingConfirmed !== null}
        title="Delete this notebook?"
        whatWillBeRemoved={`“${notebook.title}” will be deleted along with everything in it: its sources, the files uploaded to it, its conversation, and the citations on that conversation. Nothing of it can be brought back.`}
        confirmLabel="Delete notebook"
        confirming={deletingTheNotebook.removing}
        refusal={deletingTheNotebook.refusal}
        onConfirm={deletingTheNotebook.removeIt}
        onClose={deletingTheNotebook.stopConfirming}
      />
    </>
  )
}
