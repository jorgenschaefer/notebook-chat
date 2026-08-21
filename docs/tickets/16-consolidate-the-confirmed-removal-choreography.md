---
id: 16
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Three components each carry their own copy of how a confirmed removal is driven

## Satisfies
Finding from `/critique`, 2026-08-21:

> **Should-fix — the confirm-and-remove choreography is written out three times.**
>
> `app/notebooks/deleteNotebookMenu.tsx:26-77`, `app/notebooks/[notebookId]/sourceList.tsx:25-88`
> and `app/notebooks/[notebookId]/conversation.tsx:47-134` each hold their own copy of the same
> sequence: a `useRef(0)` generation counter, `const thisX = (xsBegun.current += 1)` at the top
> of the request, `setWorking(true)` / `setRefusal(null)`, the await, an early `return` when the
> counter has moved on, `setWorking(false)`, the refusal left in the open dialog on failure, and
> a `stopConfirmingTheX()` that bumps the counter and clears all three pieces of state. All three
> then pass that same function to `ConfirmDialog`'s `onClose`.
>
> The three-line comment explaining the counter — "Which deletion the dialog on the screen is
> waiting on. Nothing calls back a request that is already out…" — is copied verbatim into all
> three, as is the comment above the early return and the one above the refusal.
>
> This is one piece of knowledge in three places: how a destructive action confirmed in a dialog
> is driven, and how a request the reader walked away from is told apart from the current one and
> discarded. The copies change for the same reason — decide that a walked-away request should be
> aborted rather than ignored, or that the dialog should close on failure rather than stay open,
> and all three have to be edited in step. `coding-conventions` § *Simple design*: "Two copies
> that will change for the same reason belong in one place."
>
> The natural home is beside `ConfirmDialog`, which all three already pair with, and which is
> where the knowledge of what a confirmation dialog owes its caller already lives.

**The behaviour already works.** There is nothing new to build and no behaviour to change. Every
test over these three components passes today and must still pass afterwards, unedited except
where a test reaches for an internal that moved.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Ticket 10 built the conversation pane and its clearing, ticket 11 the source list and its
  deletion, ticket 12 the notebook menu and its deletion. All three are done, and their tests
  are what proves this change kept their behaviour.
- `ConfirmDialog` and the `useModalDialog` hook beside it already carry what a confirmation
  dialog owes its caller, including the `onClose` contract this leans on.

## Touches
- The three components named above, which keep their present behaviour exactly.
- `app/notebooks/confirmDialog.tsx` and the directory around it, if the shared piece belongs
  beside it - the decision is the implementer's.

## Provides
- One place that knows how a confirmed removal is driven and how a request the reader left behind
  is discarded, which anything confirming a destructive action later uses rather than copies.

## Out of scope
- Changing what any of the three removals does, what any dialog says, or when a dialog opens or
  closes. This is consolidation, not redesign.
- The refusal-message reading the same files also duplicate - that is ticket 17, and the two are
  separate extractions at different layers.
- Touching `OverflowMenu`, which the three share already.

## Verification
- The existing tests over all three components pass unchanged. They already pin the behaviour
  this must preserve: `deleteNotebookMenu.test.tsx` covers the walked-away attempt and the
  refusal left in the open dialog, `sourceList.test.tsx` and `conversation.test.tsx` the same for
  theirs.
- If the shared piece is a hook, it needs its own test only for behaviour no component test
  already pins.

## Record
**Commit:** bada00e

**Shipped without a quality review.** Only the code review was run, once, by deliberate
instruction against a deadline. Nothing checked that the right thing was built other than the
three component suites passing unedited, which is what this ticket's contract rests on.

**Decisions:**
- The shared piece is a hook, `useConfirmedRemoval`, beside `ConfirmDialog` rather than something
  the dialog itself owns - the ticket left the placement open. A dialog that drove the removal
  would have to hold the caller's request and its side effects, and the three differ in both;
  what they share is the state around the request, which is what a hook can hold -
  `app/notebooks/useConfirmedRemoval.ts:19`.
- Each caller translates its own `deleted`/`cleared` wording into the shared `Removal` at the
  hook's seam, rather than `deleteNotebookFromBrowser` and `deleteSourceFromBrowser` being
  changed to answer in `Removal` directly. Rejected changing them: they are outside this ticket's
  `Touches`, the wording is a deliberate choice documented at `askTheServerToRemove.ts:16`, and a
  hook that drives a clearing too can say neither word - `deleteNotebookMenu.tsx:24`.
- `whenItIsGone` is one hook parameter with a single caller: the source list puts the reader down
  on the list once the row they were standing on has gone, and only after a removal the reader
  stayed for. Rejected doing it inside the request instead, which would move focus onto the list
  while a dialog the reader opened afterwards was in front of them - `sourceList.tsx:44`.
- The hook holds what is being confirmed, so `removeIt` takes no argument and returns early when
  nothing is being confirmed. That early return cannot be reached through `ConfirmDialog`, which
  renders no buttons while it is closed; it is what lets the subject reach `remove` without a
  cast, and it is pinned - `useConfirmedRemoval.ts:43`.

**Unresolved:**
- Code review, should-fix: `deleteNotebookFromBrowser` and `deleteSourceFromBrowser` rename
  `removed` to `deleted`, and the components now rename it straight back, so `DeletedNotebook`
  and `DeletedSource` have no other consumer. Left standing: unpicking it means changing two API
  functions this ticket does not touch and editing four test files the ticket says must pass
  unedited, and the components do still speak in deletions. Worth deciding separately whether
  that wording earns its keep now that the choreography behind it is shared.
- Code review, nits, all declined: `open={... !== null}` written at three call sites (a trivial
  derivation, and a second boolean beside `beingConfirmed` would be two names for one fact);
  `Removal` imported from `askTheServerToRemove` rather than moved beside the hook (it is defined
  where it is produced, and moving it edits a file this ticket does not touch); `removeIt` not
  carrying the domain verb at the conversation's call site (inherent to one hook serving both a
  deletion and a clearing - the variable and the request it makes both carry it).
- Code review, nit: calling `removeIt()` twice in one tick would make two requests, the first of
  which lands its side effects and then has its dialog updates discarded. Unreachable through
  `ConfirmDialog`, which disables the button while the removal is under way, and the shape is
  unchanged from before this ticket. Left as it was rather than guarded here.
