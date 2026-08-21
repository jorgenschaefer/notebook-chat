'use client'

import { useEffect, useRef, type RefObject } from 'react'

/**
 * Holds a `dialog` element open or closed as its state says it should be, and hands back the ref
 * to put on it.
 *
 * Opened as a modal rather than shown: it is the browser that then traps focus inside it, dims
 * what is behind, and closes it on Escape, none of which is worth hand-rolling. Every dialog in
 * the product opens this way, so it is written once - what a browser does with a modal is one
 * piece of knowledge, and each dialog knowing it separately is three places to get it wrong.
 *
 * What the caller owes in return: an `onClose` on the element that puts the state read here back
 * to closed. The browser closes a dialog on Escape without asking, and state that still says
 * open never changes again - which leaves a dialog that cannot be reopened.
 */
export function useModalDialog(open: boolean): RefObject<HTMLDialogElement | null> {
  const frame = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (open) {
      frame.current?.showModal()
    } else {
      frame.current?.close()
    }
  }, [open])

  return frame
}
