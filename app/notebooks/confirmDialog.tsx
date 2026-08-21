'use client'

import { useId } from 'react'
import { useModalDialog } from './useModalDialog'

/**
 * The dialog every destructive action in the product is confirmed in.
 *
 * It names what will be removed rather than asking whether the reader is sure: "are you sure" is
 * a question nobody reads twice, and what a reader needs before pressing is what goes and what
 * stays. The button that does it is named for the removal rather than "OK", so the two ways out
 * read differently at a glance.
 */
export function ConfirmDialog({
  open,
  title,
  whatWillBeRemoved,
  confirmLabel,
  confirming,
  refusal,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  whatWillBeRemoved: string
  confirmLabel: string
  /** The removal is under way: it is said so, and cannot be asked for again while it is. */
  confirming: boolean
  /** Why the removal did not happen, shown where the reader is already looking. */
  refusal: string | null
  onConfirm: () => void
  /**
   * The dialog has gone, however it went: the way out, Escape, or whoever opened it closing it
   * once the removal was done. It is not "the reader backed out" - nothing here can tell those
   * apart, and a caller that needs to knows it from what its own removal answered.
   */
  onClose: () => void
}) {
  const frame = useModalDialog(open)
  const named = useId()

  return (
    // Escape closes it in the browser rather than through either button, so what opened it is
    // told the dialog is gone however it went.
    <dialog
      ref={frame}
      onClose={onClose}
      aria-labelledby={named}
      // Named only while it is on the page: what is inside the frame is rendered with the
      // dialog, and pointing at an id nothing carries tells a reader following the reference
      // that there is nothing to follow.
      aria-describedby={open ? `${named}-what-goes` : undefined}
      className="bg-background text-foreground m-auto w-full max-w-md rounded-lg border p-0 backdrop:bg-black/50"
    >
      {open && (
        <div className="flex flex-col gap-4 p-6">
          <h2 id={named} className="text-base font-semibold tracking-tight">
            {title}
          </h2>
          <p id={`${named}-what-goes`} className="text-muted-foreground text-sm">
            {whatWillBeRemoved}
          </p>
          {refusal && (
            <p role="alert" className="text-destructive text-sm">
              {refusal}
            </p>
          )}
          <div className="flex items-center justify-end gap-3">
            {confirming && <span className="text-muted-foreground text-sm">Removing…</span>}
            {/* The way out stays open while the removal is under way: a request that hangs is
                one a reader may walk away from, and walking away removes nothing. */}
            <button type="button" onClick={onClose} className="text-muted-foreground text-sm">
              Cancel
            </button>
            <button
              type="button"
              disabled={confirming}
              onClick={onConfirm}
              className="bg-destructive rounded-lg px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
