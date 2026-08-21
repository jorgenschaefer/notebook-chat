'use client'

import { useId, useRef, useState } from 'react'

/** One thing on offer in a menu: what it is called, and what pressing it does. */
export interface OverflowAction {
  label: string
  /** Nothing to offer just now: shown, and refusing the press, rather than quietly absent. */
  unavailable?: boolean
  choose: () => void
}

/**
 * A button that reveals what can be done to one thing, and takes the offer away again the moment
 * the reader leaves it.
 *
 * An overflow menu rather than buttons in the open, because everything that hangs off one in this
 * product is destructive - which is also why every item reads as destructive - and a destructive
 * action sitting in the open beside what it acts on is one that gets pressed by accident.
 *
 * A button that reveals other buttons, rather than the `menu` role and its items: that role
 * promises arrow-key navigation and a focus the reader is moved into, and promising it without
 * building it leaves a screen reader announcing a menu that does not behave like one. Ordinary
 * buttons behave the way Tab and Enter already work.
 */
export function OverflowMenu({ label, actions }: { label: string; actions: OverflowAction[] }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const revealed = useId()

  return (
    <div
      className="relative"
      // Closed by leaving it, whether by Escape or by moving on to anything outside it, so a menu
      // nobody is using is not left hanging over the page.
      onKeyDown={(pressed) => {
        if (pressed.key === 'Escape') setOpen(false)
      }}
      onBlur={(left) => {
        if (!left.currentTarget.contains(left.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? revealed : undefined}
        onClick={() => setOpen((shown) => !shown)}
        className="text-muted-foreground rounded-lg border px-2 py-1 text-xs font-medium"
      >
        ⋯
      </button>
      {open && (
        <div
          id={revealed}
          className="bg-background absolute right-0 z-10 mt-1 min-w-max rounded-lg border p-1 shadow-md"
        >
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              disabled={action.unavailable}
              // Focus is put back on the button that opened the menu before the item goes with
              // it, so that the dialog opening next records that button as what it was opened
              // from and hands focus back there when it closes. An item that unmounts first
              // leaves the reader at the top of the document.
              onClick={() => {
                trigger.current?.focus()
                setOpen(false)
                action.choose()
              }}
              className="text-destructive w-full rounded-md px-3 py-2 text-left text-sm font-medium disabled:opacity-60"
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
