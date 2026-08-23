---
id: 19
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# A deletion is renamed out of the shared vocabulary and straight back into it

## Satisfies
Finding from `/critique`, 2026-08-21:

> **Should-fix — `DeletedSource` and `DeletedNotebook` now exist only to be undone one call
> later.**
>
> `askTheServerToRemove` answers in `Removal` — `{ removed: true } | { removed: false; message }`.
> `deleteSourceFromBrowser.ts:24` and `deleteNotebookFromBrowser.ts:24` each rename that to
> `deleted`:
>
> ```ts
> return removal.removed ? { deleted: true } : { deleted: false, message: removal.message }
> ```
>
> Since ticket 16 moved the choreography into `useConfirmedRemoval`, the only production readers
> of those types rename it straight back — `sourceList.tsx:31-42` and `deleteNotebookMenu.tsx:21-38`:
>
> ```ts
> const deletion = await deleteSourceFromBrowser(source.id)
> if (!deletion.deleted) {
>   return { removed: false, message: deletion.message }
> }
> ```
>
> A grep for `DeletedSource` and `DeletedNotebook` finds the two definitions, the two signatures,
> and their own test files. Nothing else. The same shape leaves `Removal`, acquires a second
> vocabulary, and loses it again before anything reads it, so the whole round trip is an
> identity written across four files.
>
> The conventions' test for a boundary is whether a caller is spared something by it. Before
> ticket 16 these two were: the components read `deletion.deleted` in their own logic, and
> "deleted" is what the screens around them say. Now the only thing downstream of them is a hook
> that speaks `Removal`, and the wording has no reader left.
>
> This is the finding ticket 16's own `Record` left standing — "worth deciding separately whether
> that wording earns its keep now that the choreography behind it is shared." It is now decidable,
> because the consolidation that made it pointless has landed.

**Nothing a reader sees is wrong.** This is needless indirection: two shallow translations that
cancel out, and a type name that has no consumer to justify it.

Contract: the finding is resolved and every existing test still passes, once the tests that
assert on the removed vocabulary have been moved to the vocabulary that replaces it.

## Preconditions
- Ticket 16 built `useConfirmedRemoval`, which is what left the middle vocabulary without a
  reader. Its `remove` callback is the seam each component's translation currently sits in.
- Ticket 17 left `askTheServerToRemove` answering in `Removal`, with the refusal's message read
  through `lib/http/answerBody`.

## Touches
- `app/notebooks/deleteNotebookFromBrowser.ts` and
  `app/notebooks/[notebookId]/deleteSourceFromBrowser.ts` — the two API functions and the types
  they export.
- `app/notebooks/deleteNotebookMenu.tsx` and `app/notebooks/[notebookId]/sourceList.tsx` — the
  `remove` callbacks that undo the rename.
- `deleteNotebookFromBrowser.test.ts` and `deleteSourceFromBrowser.test.ts`, which assert on the
  wording being dropped, plus the stubbed return values in `sourceList.test.tsx`,
  `deleteNotebookMenu.test.tsx` and `notebookPanes.test.tsx`. These change with the vocabulary
  rather than being exempt from it — the contract above is about behaviour, not about test text.

## Provides
- One vocabulary for a deletion from the browser, from the request through to the hook that
  drives the dialog, so a reader following it makes no translation that does not translate
  anything.

## Out of scope
- `clearConversationFromBrowser`'s `cleared` wording. It is a different thing, deliberately:
  `askTheServerToRemove.ts:20` records why a clearing does not go through the shared removal, and
  a notebook that is not there is not a conversation that was cleared. Leave it alone.
- Renaming `useConfirmedRemoval`, `Removal`, or anything the hook exposes. The question here is
  which of the two existing vocabularies survives between the API function and the hook, not what
  either is called.
- Moving `Removal` to a new home, or folding `deleteSourceFromBrowser` / `deleteNotebookFromBrowser`
  into their callers. The API function stays; only its answer's wording is at issue.
- The server routes, which are untouched by this.

## Verification
- Grep for the type name chosen to go: nothing but git history may still hold it.
- The three component suites — `sourceList.test.tsx`, `deleteNotebookMenu.test.tsx`,
  `notebookPanes.test.tsx` — must still pass with only their stubbed return values changed. A
  component assertion that has to change says the behaviour moved, which this ticket does not
  permit.

## Record
Commit `33ad7a1`.

### Decisions
- `deleteSourceFromBrowser.ts:16`, `deleteNotebookFromBrowser.ts:16` — both functions keep
  `async` although neither body awaits anything any more. Rejected dropping it: the nine sibling
  `*FromBrowser` functions are all `async`, and without it a `URIError` from
  `encodeURIComponent` would leave a `Promise`-returning function as a synchronous throw. The two
  code reviews split on this one, the first arguing consistency and the second that the keyword
  is now vestigial.
- `sourceList.tsx:34`, `deleteNotebookMenu.tsx:24` — each `remove` callback now guards on success
  (`if (removal.removed)`) and returns the answer once at the end, rather than returning early on
  failure and building a fresh `{ removed: true }` after. Rejected keeping the early return: it
  would have returned the answer from two arms, which is the rewrapping this ticket removes,
  written a third way.
- `askTheServerToRemove.ts:15` — deleted the sentence describing what callers do with the answer
  rather than rewording it. `useConfirmedRemoval`'s `remove: (subject) => Promise<Removal>` makes
  a rewrapped answer a compile error, so the prose restated a rule the types already hold.

### Beyond the ticket
- `sourceList.test.tsx` and `deleteNotebookMenu.test.tsx` each gained one test pinning that the
  success side effect runs for a removal the reader walked away from. Inverting the guards made
  moving that effect into the hook's `whenItIsGone` look like a simplification, and nothing in
  the suite refused it — with the effect moved, all 942 existing tests passed. The regression is
  reachable: confirm, cancel before the answer lands, and the source stays on a list it is no
  longer in. Built here rather than deferred because this diff is what sharpened the trap.
  Ticket 20 still owns the hook-level ordering it is the mirror of; these two pin a
  component-level fact the hook's own suite cannot reach.
- `deleteSourceFromBrowser.test.ts:88` now pins `THE_SOURCE_COULD_NOT_BE_DELETED`'s exact
  wording, closing an asymmetry with `deleteNotebookFromBrowser.test.ts`, whose fallback was
  already pinned exactly.

### Unresolved
- The second code review asked for `async` to be dropped from both API functions. Not done, for
  the reason recorded above; the first code review had asked for it to be kept.
- Both reviews noted that `Removal` lives in `askTheServerToRemove.ts` — a transport module —
  while serving as the type of the whole confirmed-removal choreography, `useConfirmedRemoval`
  included. Moving it is out of scope here and wants a ticket of its own.
- A deletion is still named in two words: the actions say `delete`, the answer says `Removal`.
  That is as far as one vocabulary reaches while the screens say "Delete" and the hook's name is
  fixed. The needless translation is gone; the synonymy is deliberate and now meets inside a
  single signature rather than across four files.
