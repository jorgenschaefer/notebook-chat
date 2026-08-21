'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { PasteTextForm } from './pasteTextForm'

/**
 * The one way a source gets into a notebook.
 *
 * A dialog with a tab strip rather than a form on the page, because pasting text is one of two
 * ways in and a file is the other: they ask for different things and want the same frame, so the
 * frame is here from the first of them rather than built around the second.
 */
export function AddSourceDialog({ notebookId }: { notebookId: string }) {
  const [open, setOpen] = useState(false)
  const frame = useRef<HTMLDialogElement>(null)
  const named = useId()
  const pasteText = `${named}-paste-text`

  // Opened as a modal rather than shown: it is the browser that then traps focus inside it, dims
  // what is behind, and closes it on Escape, none of which is worth hand-rolling.
  useEffect(() => {
    if (open) {
      frame.current?.showModal()
    } else {
      frame.current?.close()
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="bg-primary text-primary-foreground rounded-lg px-3 py-2 text-sm font-medium"
      >
        Add source
      </button>
      {/* Escape closes it in the browser rather than through either button, so the state is put
          back in step here rather than only where a button was pressed. */}
      <dialog
        ref={frame}
        onClose={() => setOpen(false)}
        aria-labelledby={named}
        className="bg-background text-foreground m-auto w-full max-w-xl rounded-lg border p-0 backdrop:bg-black/50"
      >
        {open && (
          <div className="flex flex-col gap-4 p-6">
            <h2 id={named} className="text-base font-semibold tracking-tight">
              Add source
            </h2>
            <div role="tablist" aria-label="Kinds of source" className="flex gap-1 border-b">
              <button
                type="button"
                role="tab"
                id={`${pasteText}-tab`}
                aria-selected="true"
                aria-controls={pasteText}
                className="border-primary -mb-px border-b-2 px-3 py-2 text-sm font-medium"
              >
                Paste text
              </button>
            </div>
            <div id={pasteText} role="tabpanel" aria-labelledby={`${pasteText}-tab`}>
              <PasteTextForm notebookId={notebookId} onAdded={() => setOpen(false)} />
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-muted-foreground self-start text-sm"
            >
              Cancel
            </button>
          </div>
        )}
      </dialog>
    </>
  )
}
