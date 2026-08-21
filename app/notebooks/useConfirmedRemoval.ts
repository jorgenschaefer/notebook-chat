'use client'

import { useRef, useState } from 'react'
import type { Removal } from './askTheServerToRemove'

/**
 * How a removal confirmed in a dialog is driven, from the press that asks for it to the dialog
 * closing behind it.
 *
 * Every destructive action in the product is driven this way, and what its reader is shown is
 * the same throughout: the dialog says the removal is under way and takes no second press while
 * it is, and one that did not happen leaves it open on the reason - a refusal is read where the
 * reader pressed, rather than where the screen would send them next.
 *
 * Nothing calls back a request that is already out, so a reader who walks away from one is left
 * alone by it. Whatever it has to say about itself belongs to a dialog that is no longer the one
 * in front of them, and is discarded here rather than written into the next.
 */
export function useConfirmedRemoval<Subject>({
  remove,
  whenItIsGone,
}: {
  /**
   * Asks for the one thing being confirmed, and reports what came back. Whatever must happen
   * because that thing is gone belongs in here rather than after: it is gone whoever stayed to
   * watch it go, so a reader who walked away does not leave it on the screen.
   */
  remove: (subject: Subject) => Promise<Removal>
  /**
   * The removal the reader stayed for has happened and the dialog has gone. Where a caller picks
   * up what its reader is left looking at.
   */
  whenItIsGone?: () => void
}) {
  const [beingConfirmed, setBeingConfirmed] = useState<Subject | null>(null)
  const [removing, setRemoving] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // Which removal the dialog on the screen is waiting on. Nothing calls back a request that is
  // already out, so one the reader has left behind is told apart from the current one by this
  // rather than acted on when it lands.
  const removalsBegun = useRef(0)

  async function removeIt(): Promise<void> {
    // Nothing is being confirmed, so there is nothing a reader has asked to have removed.
    if (beingConfirmed === null) {
      return
    }

    const thisRemoval = (removalsBegun.current += 1)

    setRemoving(true)
    setRefusal(null)

    const removal = await remove(beingConfirmed)

    // A removal the reader left behind: whatever it has to say about itself belongs to a dialog
    // that is no longer the one in front of them.
    if (thisRemoval !== removalsBegun.current) {
      return
    }

    setRemoving(false)

    // The dialog is left open on what went wrong, so the reader reads it where they pressed and
    // can press again without finding their way back through the menu.
    if (!removal.removed) {
      setRefusal(removal.message)
      return
    }

    stopConfirming()
    whenItIsGone?.()
  }

  /**
   * The dialog is gone, however it went - the way out, Escape, or the removal it asked for
   * having happened. Whatever is still out is left behind here, so that it neither writes its
   * refusal into the next dialog nor greets it already working.
   */
  function stopConfirming(): void {
    removalsBegun.current += 1
    setRemoving(false)
    setRefusal(null)
    setBeingConfirmed(null)
  }

  return {
    /** What the dialog on the screen is asking about, or nothing while it is closed. */
    beingConfirmed,
    /**
     * Asks the reader to confirm the removal of one thing, which is what opens the dialog on it.
     * It is `removeIt` that runs once they have confirmed it.
     */
    startConfirming: (subject: Subject) => setBeingConfirmed(subject),
    /** The removal is under way. */
    removing,
    /** Why the removal did not happen, for the dialog the reader is still looking at. */
    refusal,
    removeIt,
    stopConfirming,
  }
}
