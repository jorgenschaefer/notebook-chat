'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { PasteTextForm } from './pasteTextForm'
import { UploadPdfForm } from './uploadPdfForm'

/** The two ways a source gets into a notebook, in the order a reader meets them. */
const KINDS_OF_SOURCE = [
  { kind: 'pasteText', name: 'Paste text' },
  { kind: 'uploadPdf', name: 'Upload PDF' },
] as const

type KindOfSource = (typeof KINDS_OF_SOURCE)[number]['kind']

/**
 * The one way a source gets into a notebook.
 *
 * A dialog with a tab strip rather than a form on the page, because pasting text is one of two
 * ways in and a file is the other: they ask for different things and want the same frame. It
 * opens on the paste tab every time, which is the way in that needs nothing to hand.
 */
export function AddSourceDialog({ notebookId }: { notebookId: string }) {
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<KindOfSource>('pasteText')
  const frame = useRef<HTMLDialogElement>(null)
  const named = useId()
  const panelOf = (kind: KindOfSource) => `${named}-${kind}`

  // Opened as a modal rather than shown: it is the browser that then traps focus inside it, dims
  // what is behind, and closes it on Escape, none of which is worth hand-rolling.
  useEffect(() => {
    if (open) {
      frame.current?.showModal()
    } else {
      frame.current?.close()
    }
  }, [open])

  function close(): void {
    setOpen(false)
    setChosen('pasteText')
  }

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
        onClose={close}
        aria-labelledby={named}
        className="bg-background text-foreground m-auto w-full max-w-xl rounded-lg border p-0 backdrop:bg-black/50"
      >
        {open && (
          <div className="flex flex-col gap-4 p-6">
            <h2 id={named} className="text-base font-semibold tracking-tight">
              Add source
            </h2>
            <div role="tablist" aria-label="Kinds of source" className="flex gap-1 border-b">
              {KINDS_OF_SOURCE.map(({ kind, name }) => (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  id={`${panelOf(kind)}-tab`}
                  aria-selected={kind === chosen}
                  // Named only by the tab whose panel is on the page: the other panel is not
                  // rendered at all, and pointing at an id nothing carries tells a reader
                  // following the reference that there is nothing to follow.
                  aria-controls={kind === chosen ? panelOf(kind) : undefined}
                  onClick={() => setChosen(kind)}
                  className={
                    kind === chosen
                      ? 'border-primary -mb-px border-b-2 px-3 py-2 text-sm font-medium'
                      : 'text-muted-foreground -mb-px px-3 py-2 text-sm font-medium'
                  }
                >
                  {name}
                </button>
              ))}
            </div>
            {/* Only the chosen panel is rendered, so a half-finished paste is not sitting behind
                the other tab waiting to be submitted by the form it does not belong to. */}
            <div
              id={panelOf(chosen)}
              role="tabpanel"
              aria-labelledby={`${panelOf(chosen)}-tab`}
            >
              {chosen === 'pasteText' ? (
                <PasteTextForm notebookId={notebookId} onAdded={close} />
              ) : (
                <UploadPdfForm notebookId={notebookId} onAdded={close} />
              )}
            </div>
            <button
              type="button"
              onClick={close}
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
