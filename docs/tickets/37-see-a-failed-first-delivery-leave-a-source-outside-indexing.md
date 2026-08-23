---
id: 37
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# A source whose first delivery fails early can sit outside the status C-6 names, unnoticed

## Satisfies
**C-6** - *"IF ingestion of a source fails at any step, THEN the queue consumer shall leave the
source in `INDEXING` and allow the queue's automatic retry to re-deliver"*, and its stated
verification: *"Verified by integration tests stubbing failures at the Blob fetch, store creation,
upload, and indexing-poll steps, **asserting the source stays `INDEXING` on a non-final attempt**
and lands in `FAILED` on the final one."*

Also **US-7.4** - a source the queue is retrying shows as still in progress rather than as failed.

Finding from `/trace` over the run to commit 64e4e03, 2026-08-22:

> C-6 names four steps and two outcomes each - eight cells. Six are pinned. The two that are not
> are *stays `INDEXING` on a non-final attempt* for the **Blob fetch** and for the **store
> creation**:
>
> | step | stays `INDEXING` on a non-final attempt | lands in `FAILED` on the fifth |
> | --- | --- | --- |
> | Blob fetch | **nothing** | `tests/integration/ingestion.test.ts:287` |
> | store creation | **nothing** | `:477` |
> | upload | `:426`, `:432` | `:451` |
> | indexing poll | `:520` | `:526` |
>
> The Blob-fetch cases that exist assert only that the call rejects (`:271`) and that no store was
> created (`:278`); the store-creation case asserts only that a claim failure is thrown back
> (`:572`). Neither reads the source's status.
>
> **Constructed and run** against the migrated `postgres:18` test database. The status write at
> `lib/ingestion/ingestSource.ts:71` was moved from above the `try` to inside it, below the Blob
> read and below the store creation:
>
> ```ts
>   try {
>     const contents = await contentsOf(source)
>
>     const storeName = await during('makingTheStore', () =>
>       fileSearchStoreForNotebook(ownerId, source.notebook),
>     )
>
>     await startIngestingSource(ownerId, sourceId)
> ```
>
> A source whose Blob read fails on delivery 1 now sits in **`PENDING`** while the queue waits to
> try again - which C-6 defines as *no delivery has been attempted yet*, the one thing that is
> false about it. The reader watching it (US-7.4) is told nothing is happening. `npm run test` is
> **green: 1041 passed | 3 skipped, 90 files**. Nothing failed.

**No source is stranded today.** `startIngestingSource` sits above the `try` at
`lib/ingestion/ingestSource.ts:71`, where every failing step is below it, and the comment at
`:79`-`:81` says why the ordering is what it is. There is no new product behaviour to build. What
is missing is the two cells of C-6's own verification table that were never written.

Contract: a Blob-fetch failure and a store-creation failure on a non-final delivery each leave the
source `INDEXING`, asserted, and every existing test still passes.

## Preconditions
- Ticket 05 built `lib/ingestion/ingestSource.ts`, the `during(...)` step names at `:30`-`:36`, and
  `DELIVERIES_BEFORE_INGESTION_IS_ABANDONED` at `:24`.
- Ticket 06 built the delivery-count cases in `tests/integration/ingestion.test.ts` - the
  `it.each([1, 4])` at `:426` is the exact shape the two new cases want, one step over.

## Touches
- `tests/integration/ingestion.test.ts` - two cases beside the ones at `:271` and `:572`, which
  already stub the two steps and already have the fixtures.
- Nothing in `lib/` or `app/`. The consumer is correct as it stands; it is edited only to drive the
  cases red and is restored.

## Provides
- Nothing later depends on this.

## Out of scope
- **The fifth step, `clearingAnEarlierAttempt`** (`lib/ingestion/ingestSource.ts:35`, pinned at
  `tests/integration/ingestion.test.ts:496`). It is a step C-6 does not name; adding a
  stays-`INDEXING` case for it is defensible but is not this finding, and the four C-6 names are
  the contract.
- **Moving `startIngestingSource`, or hardening it against being moved.** The code is right. What
  is asked for is a test that fails when it moves, not a second mechanism that stops it moving.
- **A `PENDING` case for the deleted-source and already-`READY` early returns** at `:63` and `:67`.
  Those return before ingestion begins on purpose and are pinned elsewhere; C-6 speaks about a
  step that *failed*.
- **`errorMessage` on a non-final attempt.** Asserting it is `null` is worth doing and is cheap,
  but the criterion's word is the status; do not let the message become the thing the case is
  really about.

## Verification
- **RED first, by moving the write.** Apply the reordering above to
  `lib/ingestion/ingestSource.ts:71` and watch the suite stay **green** - that is the defect. Then
  write the two cases, watch them fail against the moved code, then restore the code and watch them
  pass. A case written green against a consumer that already holds proves nothing.
- **Two cases, not one.** The two steps fail differently - a Blob read that rejects before any
  store exists, and a store creation that rejects with the Blob already read - and a single case
  over one of them leaves the other where it is. `tests/integration/ingestion.test.ts:426` is
  already `it.each([1, 4])` over delivery counts; matching that keeps the non-final boundary
  honest rather than testing only delivery 1.
- **Assert the status by reading the row**, the way `:426` and `:520` do, not by reading what the
  stub was called with. The defect this ticket is written for is a row in the wrong state; a
  call-count assertion cannot see it.
- **The final-attempt cases at `:287` and `:477` still hold.** They are the other half of each
  row, and a change that made the non-final case pass by writing `FAILED` early would break them -
  which is the point of keeping both.

## Record
**Commit:** 0b5fd79

**Decisions:**
- The store-creation case gets its own block rather than joining the existing non-final one, whose
  `beforeEach` rejects the upload: two failing steps stubbed at once would leave a reader working
  out which one wins. The sibling it now sits beside was renamed to name its step - `a delivery
  whose upload fails with attempts still to come` - `tests/integration/ingestion.test.ts:436`.
- The store-creation step is failed by rejecting `createFileSearchStore`, not by failing the claim
  the way `:606` does. The claim fixture removes the test accounts, so the row the case exists to
  read is gone by the time it would be read - `tests/integration/ingestion.test.ts:462`.
- Both new cases run over `[1, DELIVERIES_BEFORE_INGESTION_IS_ABANDONED - 1]`, which is now named
  once as `deliveriesWithMoreToCome` rather than spelt out at each of the three cases that want it
  - `tests/integration/ingestion.test.ts:128`.

**Unresolved:**
- Review asked that `a delivery that fails with no attempts left` be renamed for symmetry with its
  renamed sibling. Declined: that block holds a store-creation case and a clearing-step case as
  well as upload ones, so qualifying it with `upload` would be false -
  `tests/integration/ingestion.test.ts:476`.
- Review asked for a last-but-one delivery case on the indexing-poll step, so all four steps C-6
  names are boundary-honest. Declined: the poll's non-final cell is pinned at `:550`, and the
  abandonment guard it would exercise is one shared branch already caught at the boundary by three
  cases - measured, by shrinking the guard by one and watching those three fail.
- Review asked that both halves of the Blob-fetch row fail the same way - the non-final case
  rejects, the final one resolves `null`. Declined: both are `readingTheUpload` failures, the cell
  is the step rather than the mode, and covering one mode on each half exercises more of
  `contentsOf` than making them identical would.
- `ARCHITECTURE.md:493` states a local suite count that is now stale by some eighty tests. Left
  alone: the passage is a dated record of one pipeline run and the local comparison made against
  it, and the paragraph's arithmetic is built on the two numbers as they were. It is not this
  ticket's to rewrite, but it is the ticket-18 failure mode still live in a second file.
