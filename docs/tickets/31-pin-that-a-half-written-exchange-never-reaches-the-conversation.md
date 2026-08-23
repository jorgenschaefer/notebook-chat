---
id: 31
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Nothing stops the question turn being written without its answer

## Satisfies
Finding from `/trace` over the whole run, 2026-08-22:

> **US-8.1** — "given a notebook with at least one `READY` source, when I send a question, then a
> pending indicator shows until the complete answer arrives, **and both turns are persisted in one
> write**."
>
> The transaction that makes it one write is at `lib/notebooks/notebookStore.ts:658`, and removing
> it turns no test red.
>
> Constructed and run, 2026-08-22 against a migrated `postgres:18` container. The body of
> `recordAnsweredQuestionInNotebookOwnedBy` was taken out of `prisma.$transaction` and run against
> the plain client instead — same statements, same order, no atomicity:
>
> ```ts
> return await (async (transaction: typeof prisma) => {
>   // ... unchanged ...
> })(prisma)
> ```
>
> `npm run test` is **green: 90 files, 988 passed, 3 skipped** — byte for byte the same counts as
> the unmutated tree. Nothing in the suite notices that a failure between the two `message.create`
> calls now leaves the reader's question sitting alone on the conversation.
>
> The neighbouring assertions all hold under the mutation and were never about this.
> `tests/integration/conversation.test.ts:88` — "are written at one moment, so no other exchange
> can land between them" — pins the shared `createdAt`, which is written explicitly and survives
> without a transaction. `tests/integration/chat.test.ts:223` — "leaves neither turn behind, so
> there is no half-written exchange to read" — is US-8.5's case, where the model failed and the
> write was never attempted; it never reaches this code.
>
> `docs/tickets/08-ask-a-grounded-question.md` records this under *Unresolved* and is exactly
> right about it: "No test stubs a failure between the two writes of the pair, so removing the
> transaction around them would not turn the suite red." It judged the fixture not worth building
> — "Reaching inside a Prisma interactive transaction to fail its second statement is a fixture
> the rest of the suite has no use for." That judgement is what this ticket revisits, because the
> fixture turns out not to need reaching inside anything.
>
> **A reachable failure between the two writes already exists.** `lib/text/storableText.ts` refuses
> a NUL byte because a Postgres `text` column cannot hold one, and it is applied to the question
> (`lib/chat/askedQuestion.ts:1`) and to a pasted body (`lib/sources/pastedTextSource.ts:1`) —
> **not to the answer**, which comes from Gemini and is written straight through. So an answer
> carrying a NUL makes the *second* `message.create` throw after the first has committed. Run
> against the real database through the store's own entry point:
>
> | | the call | messages left on the notebook |
> | --- | --- | --- |
> | as written, with the transaction | throws | **0** |
> | with the transaction removed | throws | **1 — the `USER` turn** |
>
> That is the whole test: one row count that reads 0 today and 1 the moment the transaction goes.
>
> What the gap costs if it is ever reintroduced is specific. The conversation is append-only and
> the only removal there is takes it whole (US-8.6), so a stranded question turn cannot be edited
> or deleted out — and every later question carries the entire conversation to the model
> (US-8.4), so the model is handed a question with no answer under it for as long as the notebook
> lives.

**The behaviour is correct today and no user is exposed.** There is no new behaviour to build.
The implementer therefore writes the test RED first by *removing* the transaction, watching the
new test fail on a stranded `USER` turn, and putting it back — a test written green against a
transaction that is already there proves nothing.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Ticket 08 built `recordAnsweredQuestionInNotebookOwnedBy` and the transaction around it, and
  recorded this gap in its own `Record`.
- Ticket 05 built `lib/text/storableText.ts` and the NUL rule, which is what makes the failure
  between the two writes reachable without stubbing anything.

## Touches
- `tests/integration/conversation.test.ts`, which already owns what the conversation holds after
  an exchange is written. The new assertion belongs beside "are written at one moment", which is
  the other half of the same property.

## Provides
- Nothing later depends on this.

## Out of scope
- **Guarding the answer against a NUL byte.** It is tempting, since `canBeStored` is right there,
  and it would destroy the fixture this ticket rests on while changing no behaviour a reader sees:
  the answer already fails the write, and US-8.5's "the answer did not arrive, ask again" is what
  they are told either way. If it is worth doing it is worth its own ticket, after this one, with
  a test that does not depend on it.
- **Any change to `recordAnsweredQuestionInNotebookOwnedBy`.** The transaction is correct. This
  ticket adds the test that would notice it going, and nothing else. Removing it to watch the new
  test fail is a step in writing that test, not a change to ship.
- **The citations written inside the same transaction.** They are created nested under the answer
  turn in one statement, so there is no third write to strand. One assertion over the two turns is
  the property; a second over the citations would pin Prisma's nested-write semantics rather than
  anything this code decides.
- **Widening the fixture into a general "make Prisma fail mid-transaction" helper.** One test needs
  it, and ticket 08 was right that a harness for it would be machinery. A NUL in an answer body is
  a value, not a harness.

## Verification
- **RED is a stranded turn, not an error.** The call throws with and without the transaction, so a
  test asserting that it throws passes either way and pins nothing. What must be asserted is what
  the notebook holds afterwards: the conversation is empty. Confirm the test fails with the
  transaction removed — reporting one `USER` turn — before putting it back.
- The assertion is a row count over that notebook's messages, taken through the same owner-scoped
  read the rest of the file uses, so the test stays inside the module boundary `C-1` is built on.

## Record
**Commit:** d972580
**Decisions:**
- Asserted the whole conversation empty rather than the row count the ticket named -
  `tests/integration/conversation.test.ts:121`. Same owner-scoped read, and `toEqual([])` also
  separates an empty conversation from the `null` that read returns for a notebook that is not
  the asker's, which a count would not.
- Matched the throw on the database's own message rather than accepting any error -
  `tests/integration/conversation.test.ts:115`. Facing the review finding that a bare
  `rejects.toThrow()` cannot tell a failure between the two writes from one before the first,
  chose `/0x00/` because the deferred NUL guard on the answer would then turn this test red
  rather than leave it green and vacuous; confirmed by adding that guard and watching it fail on
  `the answer cannot be stored`. Rejected leaving it bare and carrying the warning in prose
  alone, because the person who would break it is editing the store, not this file - and the
  ticket forbids putting a comment there.
- Put `ARCHITECTURE.md:493` into the past tense, outside this ticket's `Touches`. Its "the same
  suite run locally reports 988 passed and 3 skipped" is a present claim that adding one test
  makes false, and the paragraph is a record of one pipeline run. Rejected correcting 988 to 989,
  which would have broken the 991 - 988 = 3 derivation the next sentence rests on, and rejected
  re-running the pipeline to restate 991, which is not this ticket's to do.
**Unresolved:**
- The second code review asked for "at the time" beside that count so a reader knows it is a
  snapshot. Left out: the sentence already opens "The run is the one recorded above", and every
  further word spent there is further outside a ticket that owns one test file.
