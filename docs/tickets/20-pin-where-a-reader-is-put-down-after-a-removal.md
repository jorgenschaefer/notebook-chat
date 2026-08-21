---
id: 20
status: todo
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Nothing catches a removal the reader walked away from moving their focus

## Satisfies
Finding from `/critique`, 2026-08-21:

> **Should-fix — `whenItIsGone` firing only for a removal the reader stayed for is unpinned.**
>
> `app/notebooks/useConfirmedRemoval.ts:58-72` ends a removal in a fixed order: the request that
> the reader has walked away from returns early, and only past that early return does the hook
> close the dialog and call `whenItIsGone`.
>
> ```ts
> if (thisRemoval !== removalsBegun.current) {
>   return
> }
> ...
> stopConfirming()
> whenItIsGone?.()
> ```
>
> That ordering is load-bearing. `sourceList.tsx:44` uses `whenItIsGone` to put the reader down
> on the list once the row they were standing on has gone, and ticket 16's `Record` names the
> alternative it was chosen over: doing it regardless "would move focus onto the list while a
> dialog the reader opened afterwards was in front of them."
>
> Measured 2026-08-21 on `notebooklm-mvp` at `24f0d60`: moving the call above the early return,
> so it fires for a walked-away removal too, leaves the whole unit layer green — 70 files, 636
> tests, 0 failures. Every other branch of the new hook was checked the same way and every one of
> them is caught: dropping `setRefusal(null)`, dropping the counter bump in `stopConfirming`,
> dropping `setRemoving(false)`, and not closing the dialog on success each fail between one and
> two tests. This is the one that does not.
>
> The failure it would let through: the reader opens the delete dialog on one source, confirms,
> and presses Cancel while the request is still out. The deletion lands anyway — it is gone
> whoever stayed to watch it go — and the row leaves the list. The reader then opens the delete
> dialog on a second source. Focus is pulled out of that open dialog and onto the source list
> behind it, leaving them confirming a deletion from somewhere outside the dialog that is asking.

**The code is right.** What is missing is the test that would keep it right: a decision recorded
in a ticket that is deleted when the run is accepted, and nothing in the suite holding it after
that.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Ticket 16 built `useConfirmedRemoval` and its `whenItIsGone` parameter, and
  `app/notebooks/useConfirmedRemoval.test.ts` alongside it, which already drives a removal by
  hand and lands it after the reader has walked away.
- `sourceList.test.tsx` already pins the other half of this — that a reader who stays *is* put
  down on the list once the row has gone.

## Touches
- `app/notebooks/useConfirmedRemoval.test.ts`. Its `drivenByHand` helper holds every request open
  until the test lands it, which is what this needs; it does not yet take a `whenItIsGone`.

## Provides
- A test that fails if `whenItIsGone` is called for a removal the reader is no longer waiting on,
  so where a reader is put down after a removal survives the tickets being deleted.

## Out of scope
- Changing `useConfirmedRemoval` itself, or the order it does anything in. The behaviour is
  correct; this ticket only pins it.
- The focus effect in `sourceList.tsx` and the ref behind it, which have their own test.
- Pinning the same thing again at the component level. The hook is where the ordering lives, so
  the hook's own suite is where it belongs — a second copy in `sourceList.test.tsx` would need
  the deletion held open across two dialogs and would prove the same thing more expensively.

## Verification
- The new test must fail against a hook that calls `whenItIsGone` before the staleness check, and
  pass against the hook as it stands. Write it RED that way round rather than only checking it
  goes green.
