---
id: 23
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# The address of a notebook's own page is written out wherever it is needed, and one of those places now reads it

## Satisfies
Finding from `/critique` over `befcf4c..HEAD`, 2026-08-22:

> **Should-fix — `app/notebooks/deleteNotebookMenu.tsx:32`: the URL of a notebook's own page now
> has a reader as well as writers, and nothing keeps them in step.**
>
> `/notebooks/${id}` is written out in three places:
>
> - `app/notebooks/page.tsx:57` — the `href` a card on the list links to.
> - `app/notebooks/createNotebookForm.tsx:32` — where a reader is pushed after creating one.
> - `app/notebooks/deleteNotebookMenu.tsx:32` — **new** — the guard deciding whether a deletion
>   that has landed moves the reader off the page they are standing on.
>
> The first two are writers, and duplication between them is untidy and no worse. The third is
> the first *reader*: a comparison whose behaviour is conditional on matching what those writers
> produce. `coding-conventions` names a URL under "the stored and published shape is a contract" —
> anything one place writes and another reads cannot change shape until both move.
>
> **Failure scenario.** Move a notebook's own page to `/n/[notebookId]`. `page.test.tsx:77` fails
> on its `href` assertion, so `page.tsx` and `createNotebookForm.tsx` are brought over and the
> suite goes green. `deleteNotebookMenu.tsx:32` still compares `window.location.pathname` against
> `/notebooks/${id}`, and `deleteNotebookMenu.test.tsx:21` still builds `theNotebooksOwnPage` the
> same stale way — so every deletion test passes while, in production, the guard never matches. A
> reader left standing on a deleted notebook's page is no longer taken off it, and sits on a page
> whose notebook no longer exists. Ticket 22's own `Out of scope` names that as the worse of the
> two failures it was choosing between.
>
> The `Unresolved` note ticket 22 left about `basePath` is this same hazard seen through one
> narrow lens. Closing the general shape closes that too.

**Nothing is lost and nothing is exposed.** Today the three literals agree, so no reader is
mistreated by the code as it stands; this is about the next change to the route, which has no way
of knowing the guard is watching. The remediation contract applies: the finding is resolved and
every existing test still passes.

## Preconditions
- Ticket 22 put the guard at `app/notebooks/deleteNotebookMenu.tsx:32` and pinned its branches in
  `deleteNotebookMenu.test.tsx`. Those tests keep their behaviour exactly; only how they say the
  path changes.

## Touches
- A new home in `app/notebooks/` for the one thing this ticket names: the address of a notebook's
  own page, derived from its id.
- `app/notebooks/page.tsx` — the card's link, which stops writing the address out.
- `app/notebooks/createNotebookForm.tsx` — the push after a notebook is created, likewise. It is
  outside the finding, but it is the third copy of the same knowledge and leaving it behind would
  mean the address still has two representations after this ticket claims it has one.
- `app/notebooks/deleteNotebookMenu.tsx` — the guard, which becomes the reader of that one name.
- `app/notebooks/deleteNotebookMenu.test.tsx` and `app/notebooks/page.test.tsx` — where the path
  is written out in a test, so that moving the route moves the suite with it rather than leaving
  it green against an address nothing serves.

## Provides
- Nothing later depends on this.

## Out of scope
- **Moving the route.** The address stays `/notebooks/<id>`. This ticket changes how many places
  know that, not what it is.
- **`/notebooks` itself.** The list's address is written out in `appShell.tsx:24`,
  `deleteNotebookMenu.tsx:33`, `signInForm.tsx:24` and `page.tsx`, and it is a constant with
  nothing to derive and no reader comparing against it. Leave it alone: the finding is about the
  parameterised path whose two sides must agree, and sweeping the rest in would be a route module
  nobody asked for.
- **Tolerating a `basePath` or a `trailingSlash` that `next.config.ts` does not set.** Ticket 22
  rejected that as speculative and this ticket does not revisit it. What it does is make the one
  place that would have to change, one place.
- **A general route table, a typed route helper, or anything covering the API routes under
  `app/api/`.** One name for one address that is now both written and read. The third caller is
  what earns it; there is no fourth.
- **The nits from the same review** — the widened settler type in `aDeletionStillOut`, the
  unrestored `history` in `theReaderIsOn`, the missing `refresh` assertion at
  `deleteNotebookMenu.test.tsx:227`. `/handover` triages those; do not fix them here.

## Verification
- No behaviour changes, so no new test asserts anything new. The pin is that the suite moves with
  the route: after the change, altering the address in its one place and running the suite must
  fail, rather than leaving `deleteNotebookMenu.test.tsx` green against an address nothing serves.
  Check that by hand before finishing — change the address, watch the deletion tests fail, change
  it back.
- The five tests that pin the guard's branches (`deleteNotebookMenu.test.tsx:149`, `:178`, `:196`,
  `:211`, `:227`) must still pass, still asserting on `replace` and `refresh` exactly as they do.
- `page.test.tsx:77` and `:79` assert the rendered `href` as a string. They should keep asserting
  the rendered markup rather than reaching for the helper to build their expectation — a test that
  computes its expectation the same way the code does stops being able to fail.

## Record
**Commit:** 3da3ffb577f7964b21673a187f1d5e03ce6ce893

**Decisions:**
- `app/notebooks/theNotebooksOwnPage.ts:12` - facing the ticket's "a new home in `app/notebooks/`",
  chose a function of the notebook's id in a file of its own beside the three callers, named with
  the phrase the guard's comment and the deletion test already used for the thing. Rejected a
  constant plus interpolation at each site, which leaves the shape duplicated and the reader still
  building its own string; rejected `lib/`, because this address is what the `app/notebooks/`
  directory itself serves, so the name and the route it describes move together.
- `app/notebooks/theNotebooksOwnPage.ts:13` - the id is interpolated raw, where the sibling that
  builds the API path encodes it (`deleteNotebookFromBrowser.ts:18`). Rejected encoding here: ids
  are `cuid(2)`, so encoding is the identity on every value a caller can hold, and adding it would
  change what `page.tsx` renders - a behaviour change this ticket forbids. Both reviews raised it;
  see `Unresolved`.
- `app/notebooks/deleteNotebookMenu.test.tsx:73` - the ticket's `Verification` says to change the
  address and "watch the deletion tests fail". They do not, and under this design they cannot: the
  guard and the test's fixture now derive from the one name, so they move together. Checked by
  hand as the ticket asks - moving the address to `/n/<id>` turns the suite red at
  `page.test.tsx:80` and `createNotebookForm.test.tsx:46`, which is the binding half of that same
  bullet ("altering the address in its one place and running the suite must fail"). Chose the
  binding sentence over the parenthetical, since a deletion test that failed on a route move could
  only do so by holding the stale literal the finding condemns.
- `app/notebooks/createNotebookForm.test.tsx:46`, `page.test.tsx:77` - both assertions keep the
  address spelled out, and both now carry a comment saying why. `createNotebookForm.test.tsx` is
  not in `Touches`; it is the second of the two pins that redden on a route move, and the first
  round of comments guarded only one of them, which would have invited the surviving literal to be
  tidied into the helper. This came out of the code review.

**Unresolved:**
- Both reviews asked for `encodeURIComponent` in `theNotebooksOwnPage`, on the grounds that
  `window.location.pathname` is always the encoded form, so the guard at
  `deleteNotebookMenu.tsx:33` would fail to match - and fail open, leaving a reader on a deleted
  notebook's page - for any id needing encoding. Declined as unreachable and out of this ticket's
  contract: `prisma/schema.prisma:24` makes every id a `cuid(2)`. It is the same shape of hazard
  this ticket's `Out of scope` defers for `basePath` and `trailingSlash`, and the remedy is the
  same one this ticket delivers: the place that would have to change is now one place. Worth
  triaging rather than forgetting, because the failure is silent.
- The code review's dependent finding, a `theNotebooksOwnPage.test.ts` asserting the built string
  survives a round trip through `pathname` encoding, is declined with it - it fails today and
  passes only once the encoding above is added.
- Nothing in the suite would catch a route move done properly. Renaming
  `app/notebooks/[notebookId]/` and this one line together leaves every card linking to a page
  that is served, and leaves `page.test.tsx` and `createNotebookForm.test.tsx` red only because
  they spell the old address out - which is the intended signal, not a check that the directory
  and the name agree. The quality review confirmed this by doing the rename.
