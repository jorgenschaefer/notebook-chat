---
id: 22
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# A notebook deletion the reader walked away from pulls them off whatever page they went to

## Satisfies
Finding from `/critique` over the `finalize` branch, 2026-08-21:

> **Should-fix — `router.replace('/notebooks')` runs for a removal the reader is no longer
> watching, and takes them off a page that has nothing to do with the notebook that went.**
>
> `app/notebooks/deleteNotebookMenu.tsx:24-34` performs the navigation inside the `remove`
> callback, so it runs on every successful deletion — including one whose dialog the reader
> closed, and including one whose component has since unmounted:
>
> ```ts
> if (removal.removed) {
>   router.replace('/notebooks')
>   router.refresh()
> }
> ```
>
> The comment beside it reasons about two readers: the one on the notebook's own page, who must
> be taken off it, and the one deleting from the list, for whom `replace('/notebooks')` is a
> no-op. There is a third. `DeleteNotebookMenu` is rendered once per card on the list
> (`app/notebooks/page.tsx:62`) as well as beside the title on a notebook's own page
> (`app/notebooks/appShell.tsx:33`), and `askTheServerToRemove.ts:7` waits up to ten seconds
> before giving up — long enough for that reader to go somewhere else.
>
> **Failure scenario.** On `/notebooks`, open the overflow menu on notebook A, choose *Delete
> notebook*, and confirm. The `DELETE` goes out. While it is still in flight, press *Cancel* —
> the dialog's way out stays enabled during a removal by design
> (`app/notebooks/confirmDialog.tsx:71-75`) — and then click into notebook B. The card's
> `DeleteNotebookMenu` unmounts, but the pending promise's continuation still holds the router.
> The `DELETE` answers `204`, `remove` resumes, and `router.replace('/notebooks')` pulls the
> reader out of `/notebooks/B` and back to the list, mid-read, with no press of theirs behind it.
> `router.refresh()` in the same block is correct and must keep running: the list has to lose the
> card whether or not anybody stayed to watch.
>
> This is what `coding-conventions` means by "whatever started an effect cancels it": an in-flight
> request outliving its component and writing into something that is gone. The branch did not
> introduce the behaviour — it ran unconditionally after the success guard before ticket 19
> rewrote it — but `deleteNotebookMenu.test.tsx:149` is new, and it now pins the walked-away
> navigation as intended, which is what makes this decidable rather than incidental.

**Nothing is lost and nothing is exposed.** This is a navigation a reader did not ask for, in a
race the product's own ten-second timeout makes reachable. The remediation contract applies: the
finding is resolved and every existing test still passes, except where an existing test asserts
the behaviour being corrected.

## Preconditions
- Ticket 16 built `useConfirmedRemoval` and its `remove` callback, which is the seam the
  navigation sits in, and `whenItIsGone`, which fires only for a removal the reader stayed for.
- Ticket 19 inverted this callback's guard to `if (removal.removed)` and added
  `deleteNotebookMenu.test.tsx:149`, the test that pins the navigation for a walked-away removal.
- `app/notebooks/confirmDialog.tsx` leaves *Cancel* enabled while a removal is under way, which is
  deliberate and stays that way.

## Touches
- `app/notebooks/deleteNotebookMenu.tsx` — the `remove` callback, specifically which of its two
  router calls is conditional on the reader still being where the deleted notebook was.
- `app/notebooks/deleteNotebookMenu.test.tsx` — the walked-away test at `:149`, whose assertion
  changes with the behaviour, and the stayed-for tests at `:128` and `:137`, which must keep
  passing untouched.

## Provides
- Nothing later depends on this.

## Out of scope
- **`whenItIsGone` as the fix.** It fires only for a removal the reader stayed for, so routing the
  `replace` through it would strand a reader who confirmed on `/notebooks/A`, pressed *Cancel*,
  and stayed there — on a page whose notebook no longer exists. That is the worse failure, and it
  is the one the current code was written to avoid. Whatever is built here must still take *that*
  reader off the page.
- **`router.refresh()`.** It is right unconditionally: the server-rendered list must lose the card
  however the deletion ended. Leave it outside whatever guard the `replace` gains.
- **The source list's equivalent.** `sourceList.tsx:34-38` calls `onSourceDeleted` for a
  walked-away deletion too, and that is correct — a list still holding a source the notebook does
  not is a list of something that is not there. It moves no reader anywhere. Do not touch it, and
  do not touch its test at `sourceList.test.tsx:258`.
- **Aborting the request when the dialog closes.** Cancelling the dialog deliberately does not
  cancel the deletion — the notebook is gone whoever stayed to watch it go. This ticket changes
  where the reader ends up, not whether the removal happens.
- **`useConfirmedRemoval` itself, `Removal`, or where either lives.** The hook's ordering is
  correct and pinned by `useConfirmedRemoval.test.ts`; the fix belongs in the one caller that
  navigates.

## Verification
- The new test must fail against the code as it stands: a reader who confirmed on `/notebooks`,
  cancelled, and is now somewhere else when the deletion lands is *not* sent to `/notebooks`.
  Write it RED that way round. The component reads the current location from a hook, so the test
  drives it by what that hook returns rather than by navigating for real.
- The stayed-for case keeps its two existing pins — `replace` to `/notebooks` and `refresh` —
  and gains one more: a reader still standing on the deleted notebook's own page is taken off it
  even when they walked away from the dialog first. That is the case the guard must not swallow.
- `router.refresh()` must still be asserted for the walked-away deletion. A fix that guards both
  calls together leaves the list showing a notebook that is gone.

## Record
**Commit:** 0fcf067e363e4df0af980d4e6c432c14df213736

**Decisions:**
- `app/notebooks/deleteNotebookMenu.tsx:33` - facing the ticket's expectation that the component
  read the current location from a hook, read `window.location.pathname` when the deletion lands
  instead; rejected `usePathname()` because its value is captured in the `remove` closure at the
  moment the reader confirms, which fixes the list-card case but leaves the menu on a notebook's
  own page still pulling off a reader who confirmed there, cancelled, and opened another notebook
  - the finding's own "component has since unmounted" case. A hook cannot be re-read for a
  component that is gone; the browser can. The tests drive it with `history.replaceState` rather
  than by navigating for real, which is what the ticket's `Verification` was protecting.
- `app/notebooks/deleteNotebookMenu.tsx:33` - the comparison is against the path Next is
  configured to serve today (`next.config.ts` sets no `basePath` and no `trailingSlash`), so
  `window.location.pathname` and the `/notebooks/<id>` a card links to agree. Rejected making the
  guard tolerate a `basePath` that does not exist, as speculative - noted below because the
  failure mode is silent rather than loud.

**Unresolved:**
- Adding a `basePath` or `trailingSlash` to `next.config.ts` would break this comparison quietly:
  the guard would stop matching and a reader left on a deleted notebook's page would no longer be
  taken off it, which the ticket names as the worse of the two failures. Nothing warns; the
  suite's paths would have to move with the config.
- A deletion landing inside a client navigation that has been clicked but has not yet committed
  still reads the page the reader is leaving, because the app router writes to history on commit.
  That window is a pending transition rather than the ten seconds the deletion is given, and no
  location API in this stack reports the destination earlier.
