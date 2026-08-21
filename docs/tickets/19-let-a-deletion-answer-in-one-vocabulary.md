---
id: 19
status: todo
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
