---
id: 28
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# A deletion's caller can put its own words in place of the server's, and nothing goes red

## Satisfies
- **US-10.3** - a source the search index would not release is reported to its reader
- **US-11.2** - a notebook whose store would not delete surfaces the failure

Finding from `/trace` over the commits since ticket 25, 2026-08-22:

> **The caller-level relay of a refusal's wording was pinned before this run and is not pinned
> after it.** Ticket 26 moved the protocol's nine cases out of the two caller suites and into
> `askTheServerToRemove.test.ts`, which was right. What went with them was the one case that was
> never only the protocol's: that each caller hands the protocol's *refusal* back whole rather
> than replacing its message.
>
> Measured by mutation, running the unit layer over each mutant in turn. Applied to
> `deleteNotebookFromBrowser.ts`:
>
> ```ts
> const removal = await askTheServerToRemove(
>   `/api/notebooks/${encodeURIComponent(notebookId)}`,
>   THE_NOTEBOOK_COULD_NOT_BE_DELETED,
> )
> return removal.removed ? removal : { removed: false, message: THE_NOTEBOOK_COULD_NOT_BE_DELETED }
> ```
>
> **Survives: 72 files, 659 tests, all green.** The same mutant applied to
> `deleteSourceFromBrowser.ts` also survives. Restoring the two caller test files as they stood at
> `a175f09` and re-running the same mutant: **killed**, by
> `deleteNotebookFromBrowser.test.ts > comes back with what the server said, which is worded for
> its reader`. The coverage existed before this run and does not exist after it.
>
> Every other mutant tried over the removal protocol and its two callers was killed - `200`
> accepted as gone, either arm of the status check dropped, the verb changed, the deadline removed
> or moved to 60 s, a dead connection counted as gone, the server's words ignored inside the
> protocol, `encodeURIComponent` dropped, the two addresses swapped, the two wordings swapped.
> This is the one hole.
>
> It is not hypothetical and it is not cosmetic. `app/api/sources/[sourceId]/route.ts:33` answers
> `503` with `{ message: deletion.message }`, which is the search index's own reason, and
> `sourceList.tsx:32` and `deleteNotebookMenu.tsx:23` hand `removal.message` to
> `useConfirmedRemoval` to put on the screen. Under the mutant the reader is told "The source could
> not be deleted. Try again in a moment." for a failure that trying again does not clear - which is
> US-10.3's "report the failure" turned into a wrong instruction, with the whole suite green.

**The behaviour is correct today and no production line changes here.** Both callers are two
arguments and a call, and they relay the answer whole because they do nothing else. This ticket
pins that, so that the next edit which grows one of them into a conditional is answered by a red
test rather than only by a reviewer noticing.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Ticket 16 built `app/notebooks/askTheServerToRemove.ts` as the one place the removal protocol is
  written, and ticket 26 pinned all nine of its cases in `askTheServerToRemove.test.ts` beside it.
- Ticket 26 left each caller suite holding what is that caller's alone: the address, the escaping
  of the id, the fallback wording it hands in, and that it hands the protocol's answer back.
- Ticket 26's `Unresolved` records this gap and why it declined to close it: pinning it by driving
  a refusal that carries words through `fetch` would put the protocol's refusal semantics - which
  status is a refusal, which field its message is read from - back into the two files it had just
  emptied of exactly that. That objection is correct and this ticket does not overrule it. See
  `Verification` for the shape that satisfies both.

## Touches
- `app/notebooks/deleteNotebookFromBrowser.test.ts` and
  `app/notebooks/[notebookId]/deleteSourceFromBrowser.test.ts` - the two suites ticket 26 left,
  which are where a caller's own behaviour is asserted.

## Provides
- A statement in each caller's suite that the answer it returns is the answer it was given,
  message and all - so a caller that starts composing wording of its own is caught where it is
  written rather than at the screen.

## Out of scope
- **Any change to production code.** `askTheServerToRemove.ts` and both API functions are right as
  they stand; the whole finding is that nothing holds them there. A production line that changes
  says the work went somewhere it was not asked to go.
- **`askTheServerToRemove.test.ts`.** The protocol's nine cases are pinned and every mutant over
  them dies. Do not add to it, and do not move anything back out of it.
- **`clearConversationFromBrowser`.** It speaks its own protocol deliberately and has no wrapper
  to relay through; `clearConversationFromBrowser.test.ts:47` already holds its own version of
  this. Nothing there is a duplicate of anything.
- **The route handlers and `deleteSourceFromNotebook`.** That the server composes a reason at all
  is pinned in the integration layer and is not what this is about.
- **Widening what either caller suite covers otherwise.** One case per file. A second wants its
  own reason.

## Verification
RED first, and the mutation is the one from the finding: replace each caller's body with the
conditional quoted above, confirm the new test in that caller's file goes red, and confirm
`askTheServerToRemove.test.ts` stays **green** - if it also fails, the gap is not where this ticket
says it is and the finding needs re-reading before anything is built. Then restore the two-argument
call and confirm `npm run check` is green.

**Stub `askTheServerToRemove` rather than `fetch` in the two caller files.** This is what answers
ticket 26's objection instead of arguing with it: a caller test that mocks the protocol module
names no status, no body and no field, so the refusal semantics stay in one place, and the
assertion becomes the plain thing it always was - the caller returns what it was handed. It is also
the layout the components above already use on these very functions
(`sourceList.test.tsx:10`, `deleteNotebookMenu.test.tsx:10`).

`vi.mock` is hoisted over the whole file, so each caller suite is stubbed at the module below it
throughout rather than in one `describe`; its other three cases are read off the stub's arguments
instead of off `fetch`, which says the same thing more directly - the address it was called at, the
escaped id in that address, and the wording handed in as the second argument. Driving a refusal
that carries the server's words through the stub and asserting the caller's answer is that same
answer is then the fourth, and the one this ticket exists for. Asserting identity rather than
equality is the stronger form and costs nothing.

Do not stub `fetch` and a module in the same file. If the module stub turns out not to work here
for a reason the code shows, say so in `Record` and fall back to driving a `503` carrying a message
through `fetch` - the coverage is what matters and the shape is the preference.

## Record
Commit `5b2e91a`.

**Decisions:**
- Kept the `comes back as deleted` case in both suites
  (`deleteNotebookFromBrowser.test.ts:46`, `deleteSourceFromBrowser.test.ts:44`), restated against
  the stub, though `Verification`'s enumeration of the shape lists only three retained cases and
  does not account for it. Dropping it was the first thing built and the quality review killed it:
  `Contract` says every existing test still passes, and the mutant
  `removal.removed ? { removed: false, message: THE_..._COULD_NOT_BE_DELETED } : removal`
  typechecks and survives without it - a deletion that succeeded reported to the reader as a
  failure, which is the same finding on the opposite arm. Retaining coverage that already existed
  is not the widening `Out of scope` forbids.
- The refusal case asserts identity **and** content
  (`deleteNotebookFromBrowser.test.ts:65-66`), where `Verification` asks only for identity and
  calls it "the stronger form". On this arm it is not: a caller that writes
  `removal.message = THE_..._COULD_NOT_BE_DELETED` and returns the same object satisfies `toBe`,
  passes `tsc`, and puts its own words on the reader's screen - reproduced, then killed by the
  added `toEqual`. The comment beside the two assertions says why neither alone is enough.
- Identity alone is kept on the success arm (`:51`). `Removal`'s success case has no field an
  in-place write could change without failing typecheck, so there identity has no blind spot and
  is strictly stronger than equality. Adjudicated against the second code review, which called it
  no better than `toEqual` - true of the mutants it uniquely kills, but it costs one line and
  those mutants are the caller composing an object of its own, which is what this ticket watches
  for.
- Three `describe` blocks per file rather than the two the suites had, so that each premise is
  true of every case inside it. The wording handed in is asked for whatever comes back, so it
  cannot sit under a block that says the server refused; and the relay of a success cannot sit
  under one that says it deleted nothing.

**Unresolved:**
- A caller that asks twice - relaying the first answer on success and re-asking on a refusal -
  passes every case, because both accessors read `mock.calls[0]` and the second call returns the
  same stub answer. It issues a second `DELETE`. The suite had the identical hole before this
  change, reading `fetchStub.mock.calls[0][0]`. Not closed: it needs a call-count assertion,
  which pins the wiring rather than what the code produces, and `Out of scope` puts a second case
  per file outside this ticket. Raised by the second code review.
- The five-line comment heading each suite is byte-identical in both files. The second code
  review asked for it in one place with a pointer from each. Declined: both homes it proposed -
  `askTheServerToRemove.ts` and `askTheServerToRemove.test.ts` - are named in `Out of scope`, the
  first as production code and the second by name. Shortened instead, from the longer version the
  first code review found hard to read; the three-line comment it replaces was already duplicated
  the same way.
- The identity blocker above was found by the **second** code-review round and fixed without a
  third, which the two-round bound would otherwise make a halt. Taken as a defect resolved rather
  than one standing after two passes: the fix is one assertion, and it is verified mechanically
  rather than by opinion - both in-place variants were reproduced green, then turned red, and the
  full mutation set re-run against the finished suites.
