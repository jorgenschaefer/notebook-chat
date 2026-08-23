---
id: 26
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# The protocol a removal speaks is pinned beside the module that speaks it, once

## Satisfies
Finding from `/critique` over tickets 19-25, 2026-08-22:

> **Should-fix — the removal protocol is asserted twice and the module holding it has no test of
> its own.**
>
> `askTheServerToRemove.ts` is the whole of the protocol: which status means gone, which means
> refused, where the reader's words come from when the refusal carried none, and how long a
> hanging connection is waited on. It has no test file beside it.
>
> Its two callers do. After ticket 19 both are two arguments and a call:
>
> ```ts
> export async function deleteNotebookFromBrowser(notebookId: string): Promise<Removal> {
>   return askTheServerToRemove(
>     `/api/notebooks/${encodeURIComponent(notebookId)}`,
>     THE_NOTEBOOK_COULD_NOT_BE_DELETED,
>   )
> }
> ```
>
> `deleteNotebookFromBrowser.test.ts` (113 lines) and `deleteSourceFromBrowser.test.ts` (104
> lines) each stub `fetch` and walk the same nine cases: the address and method, the escaped id,
> `204` is gone, `200` is not, `404` is gone, `503` carries the server's words back, a refusal
> with no words for a reader gets ours, no answer at all gets ours, and the request carries an
> `AbortSignal`. Seven of the nine differ between the two files only in a URL prefix and a
> sentence of fallback wording. Both suites drive the identical function underneath.
>
> Before ticket 19 each file had a sliver of its own to pin: the wrapper renamed `removed` to
> `deleted`, and that rename was the file's subject. Ticket 19 removed the rename and was right
> to. What it left is two copies of one piece of knowledge, which is the duplication rule's own
> case: a change to the protocol - `410` counting as gone, the timeout moving, the refusal
> reading a different field - is one edit to `askTheServerToRemove.ts` and the same edit to two
> test files that never name it.
>
> The reader's cost is the mirror of it. Someone changing `askTheServerToRemove.ts` looks beside
> it for the tests that hold it still, finds none, and has to discover that its coverage lives
> two directories apart under two other names.

**Nothing a reader of the product sees is wrong, and no behaviour changes here.** This is one
piece of knowledge with two representations, and a module whose tests are not where anyone would
look for them.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Ticket 16 built `app/notebooks/askTheServerToRemove.ts` as the one place the removal protocol
  is written, and `useConfirmedRemoval` as the choreography above it.
- Ticket 17 left the refusal's message read through `lib/http/answerBody`, so the fallback
  wording each caller hands in is the only wording either owns.
- Ticket 19 removed the vocabulary translation the two API functions used to perform, which is
  what left their suites saying the same thing twice.

## Touches
- `app/notebooks/askTheServerToRemove.ts` gains the test file it has never had, beside it, in the
  layout every other module here uses.
- `app/notebooks/deleteNotebookFromBrowser.test.ts` and
  `app/notebooks/[notebookId]/deleteSourceFromBrowser.test.ts` keep what is theirs alone and lose
  what is the protocol's.

## Provides
- One place a change to the removal protocol is answered by a red test, so a later removal added
  through `askTheServerToRemove` inherits the protocol's coverage rather than copying it.

## Out of scope
- **Any change to production code.** `askTheServerToRemove.ts` and both API functions are right
  as they stand. This ticket moves and de-duplicates tests; a production line that changes says
  the work went somewhere it was not asked to go.
- **Folding `deleteNotebookFromBrowser` or `deleteSourceFromBrowser` into their callers.** Each
  binds an address to a wording and carries the domain name of its action, which is what the
  layering asks of an API function. They stay.
- **Moving `Removal` out of `askTheServerToRemove.ts`.** Ticket 19's `Record` left that standing
  and asked for a ticket of its own; it is a question about where a type lives, not about what is
  tested, and answering it here would make this diff two changes.
- **`clearConversationFromBrowser`.** It speaks its own protocol deliberately -
  `askTheServerToRemove.ts:18` records why - and its tests are not duplicates of anything.
- **Widening what is covered.** The nine cases are the nine that exist today. This is a move, not
  a coverage exercise; a new case wants its own reason.

## Verification
What each file is left holding is the point, so name it before moving anything.

- **Stays with each API function**, because it is that function's alone and nothing else asserts
  it: the address and method it asks on, the escaping of the id it puts in that address, and the
  exact fallback wording it hands in - which is reachable only by driving a refusal with no words
  through the wrapper, so that test necessarily stays here rather than moving.
- **Moves to `askTheServerToRemove.test.ts`**, driven against `askTheServerToRemove` directly
  with an address and a wording of the test's own choosing: `204` and `404` are gone, `200` and
  any other agreeable status are not, a refusal carrying a message for a reader hands that
  message back, one carrying none or arriving as no answer at all hands back the caller's
  wording, and the request is given up on rather than waited on - which is where the
  `AbortSignal.timeout(10_000)` assertion belongs, since the duration is the protocol's constant
  and neither caller names it.

Then confirm the move actually moved something rather than deleting it: break
`askTheServerToRemove.ts` on purpose - accept `200` as gone - and confirm the new file goes red.
Restore it, and confirm `npm run check` is green with the same number of tests it had before, less
the duplicates removed.

## Record
Commit `b935f79`.

**Decisions:**
- Moved the `method: 'DELETE'` assertion to `askTheServerToRemove.test.ts:34` rather than
  leaving it with each API function as `Verification` says. The verb is decided at
  `askTheServerToRemove.ts:31` and neither caller names it, so by the same sentence's own reason
  - what stays is "that function's alone and nothing else asserts it" - it is not theirs. Both
  reviews raised it independently: kept where the ticket put it, a change to the verb was one
  production edit answered by two red files that never mention the protocol, which is the
  finding this ticket exists to resolve.
- Each caller keeps a test that it hands the protocol's answer back
  (`deleteNotebookFromBrowser.test.ts:39`, `deleteSourceFromBrowser.test.ts:39`), which
  `Verification` does not list. Without it a caller could ignore the answer and report every
  deletion as failed with the whole suite green - the reader watches a notebook that is gone
  from the account stay on the screen. `clearConversationFromBrowser.test.ts:47` holds the same
  test for the API function that has no wrapper, so this is the layout the project already uses.
- The `describe` blocks in the new file follow `clearConversationFromBrowser.test.ts` rather than
  the two files the cases came from, so that each block's premise is true of the tests inside it:
  a `200` from a captive portal is not a removal the server carried out, and a request given up
  on is not one that was refused.
- Left the nine cases as nine. `Verification` reads "`200` and any other agreeable status are
  not", which could be an `it.each` over several statuses; taken as naming what the one case
  means rather than asking for more, since `Out of scope` says a new case wants its own reason.

**Unresolved:**
- A caller could relay the protocol's success answer and substitute its own wording for a
  refusal that carried the server's - `return removal.removed ? removal : { removed: false,
  message: THE_NOTEBOOK_COULD_NOT_BE_DELETED }` - and the suite stays green. The remaining
  refusal test drives a `500` with no body, whose expected message is the fallback either way,
  so it cannot tell a relayed message from a substituted one. Raised by the second code review.
  Not built: pinning it means driving a refusal carrying words through each caller, which puts
  the protocol's refusal semantics back into the two files this ticket empties of exactly that,
  and a later change to which field a refusal is read from would again be answered by three red
  files. The risk it leaves is an edit that grows a two-line delegation into a conditional -
  visible in review, where this trade is not.
- The failure diagnostic when a request carries no deadline is a `TypeError` thrown inside the
  fetch stub rather than an assertion naming the missing signal
  (`askTheServerToRemove.test.ts:69`). The mutant is killed either way. Left as it is: it is the
  form `clearConversationFromBrowser.test.ts:62` already uses, and a guard added only to reword
  a failure nobody has seen is machinery for its own sake.
