'use client'

import { useRouter } from 'next/navigation'
import { ConfirmDialog } from './confirmDialog'
import { deleteNotebookFromBrowser } from './deleteNotebookFromBrowser'
import { OverflowMenu } from './overflowMenu'
import { theNotebooksOwnPage } from './theNotebooksOwnPage'
import { useConfirmedRemoval } from './useConfirmedRemoval'

/**
 * What can be done to one whole notebook, which is deleting it - offered wherever a notebook is
 * named, on its card in the list and beside its title while it is open.
 *
 * A reader left on the deleted notebook's own page is put on the list of notebooks, that page
 * having nothing behind it any more. A reader anywhere else is not moved: the deletion outlives
 * the dialog it was confirmed in, and by the time it lands they may be reading something that has
 * nothing to do with the notebook that went.
 */
export function DeleteNotebookMenu({ notebook }: { notebook: { id: string; title: string } }) {
  const router = useRouter()
  const deletingTheNotebook = useConfirmedRemoval({
    async remove({ id }: { id: string }) {
      const removal = await deleteNotebookFromBrowser(id)

      if (removal.removed) {
        // Where the reader is, read as the deletion lands rather than where they were when they
        // asked for it: nothing calls a deletion back, so it outlives the dialog it was confirmed
        // in and often the menu that asked for it. The browser knows where the reader ended up; a
        // component that has since unmounted does not.
        //
        // Replaced rather than pushed, so that the notebook that has just gone is not somewhere
        // Back returns to.
        if (window.location.pathname === theNotebooksOwnPage(id)) {
          router.replace('/notebooks')
        }

        // The list is rendered on the server for whoever the cookie names, so the cached render
        // holding this notebook goes with it - whether or not anybody stayed to watch it go.
        router.refresh()
      }

      return removal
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
