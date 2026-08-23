---
id: 38
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# A Gemini store can be created while a notebook is still empty and nothing notices

## Satisfies
**US-3.3** - *"WHILE a notebook has no sources, the system shall hold `fileSearchStoreName` null
**and shall create no Gemini store**. Why: store creation is an external call that can fail;
deferring it to first upload keeps notebook creation a pure database write with no failure
mode."*

Finding from `/trace` over the run to commit 64e4e03, 2026-08-22:

> US-3.3 has two clauses. The column being null is pinned - `tests/integration/notebooks.test.ts:50`
> reads it back off a fresh row. *Shall create no Gemini store* is pinned by nothing.
> `createFileSearchStore` is not mentioned in `app/api/notebooks/route.test.ts` or in
> `tests/integration/notebooks.test.ts` at all, in either direction.
>
> **Constructed and run** against the migrated `postgres:18` test database. First, the real call
> added to `app/api/notebooks/route.ts` above `createNotebookOwnedBy`:
>
> ```ts
> await createFileSearchStore(title.title)
> const notebook = await createNotebookOwnedBy(ownerId, title.title)
> ```
>
> Three tests fail - but on inspection they fail because the Gemini client is unmocked in those
> files and *throws*. That is the criterion being defended by an accident of the fixtures, not by
> an assertion. Replacing the call with one that **succeeds**, which is what the criterion is
> actually about:
>
> ```ts
> await Promise.resolve('fileSearchStores/pretend-this-was-created-at-gemini')
> const notebook = await createNotebookOwnedBy(ownerId, title.title)
> ```
>
> `npm run test` is **green: 1041 passed | 3 skipped, 90 files**. Nothing failed. A notebook that
> creates its store on the way in - the exact failure mode the criterion's *why* is written
> against, an external call on a path the spec wants to be a pure database write - ships with the
> suite green, and the column stays null the whole time, so the clause that *is* pinned goes on
> holding.
>
> The idiom for the missing assertion already exists in this repository:
> `tests/integration/ingestion.test.ts:283` is `expect(createFileSearchStore).not.toHaveBeenCalled()`.

**No store is created early today.** The only caller of `createFileSearchStore` is
`lib/ingestion/ingestSource.ts:173`, reached from the consumer and from nowhere else, and
`lib/notebooks/notebookStore.ts:36`-`:38` is the pure write the criterion asks for. There is no new
product behaviour to build. What is missing is the clause of US-3.3 that is only asserted in prose.

Contract: creating a notebook while making any Gemini store fails the suite, and every existing
test still passes.

## Preconditions
- Ticket 04 built `createNotebookOwnedBy` in `lib/notebooks/notebookStore.ts:36` and
  `app/api/notebooks/route.ts`, and `tests/integration/notebooks.test.ts` as the place a notebook's
  own properties are proven.
- Ticket 05 built `lib/gemini/fileSearchStore.ts` and, in `tests/integration/ingestion.test.ts:283`,
  the not-called assertion this ticket wants one file over.

## Touches
- `app/api/notebooks/route.test.ts`, which already mocks `notebookStore` and is where the route's
  own behaviour is pinned - and/or `tests/integration/notebooks.test.ts:50`, beside the assertion
  on the null column, which is the criterion's other clause.
- Nothing in `lib/` or `app/` production code. The path is correct as it stands; it is edited only
  to drive the test red and is restored.

## Provides
- Nothing later depends on this.

## Out of scope
- **Asserting no *other* external call is made on notebook creation** - no Blob write, no queue
  publish. Defensible, but US-3.3 names the store, and a criterion pinned by a test about
  something wider is a criterion that can be broken without the test noticing which part gave.
- **Making the fixtures fail loudly on an unmocked Gemini client.** That the client throws is what
  made this look pinned; a general fixture rule is an improvement to the whole suite and a much
  larger change than the finding calls for. If it is worth doing it is worth its own ticket.
- **The lazy-creation path itself.** `fileSearchStoreForNotebook` and its compare-and-swap
  (C-12) are pinned by ticket 05's and ticket 06's work and are not this ticket's to revisit.
- **A database constraint forbidding a non-null `fileSearchStoreName` on a sourceless notebook.**
  The column is legitimately non-null the moment the first source is indexed, and the notebook is
  sourceless right up to that write; the invariant is about *when the call happens*, which no
  column constraint can see.

## Verification
- **RED first, by injection.** Put the succeeding stand-in above into `app/api/notebooks/route.ts`
  and watch the suite stay **green** - that is the defect. Then write the assertion, watch it fail
  against a call that *succeeds*, then take the injection out. Watching it fail against a call that
  *throws* proves only that the fixture is unmocked, which is what already happens today.
- **The store must be mocked where the assertion lives**, so the case turns on the call having been
  made rather than on the client blowing up. `tests/integration/ingestion.test.ts` already mocks
  `@/lib/gemini/fileSearchStore`; the same `vi.mock` is what makes `not.toHaveBeenCalled()` mean
  what it says.
- **Both clauses asserted together, in one place if possible.** The criterion is *null column* and
  *no call*; they are one behaviour seen from two sides, and splitting them across files is how the
  second one got lost.
- **The existing null-column assertion at `tests/integration/notebooks.test.ts:50` still holds**,
  and the ingestion path's own store creation at `tests/integration/ingestion.test.ts:214` still
  holds - a change that stopped the store being created *at all* must fail there, not pass here.

## Record
**Commit:** 990d20c

**Decisions:**
- The assertion is driven through `POST /api/notebooks` rather than through `createNotebookOwnedBy`,
  and lives beside the existing null-column test - `tests/integration/notebooks.test.ts:110`. The
  ticket left the placement open between the route's own test file and the integration file. The
  route's test file mocks `@/lib/notebooks/notebookStore` wholesale, so a store created down in
  `createNotebookOwnedBy` would slip past an assertion written there; going through the route
  against the real database covers both layers and lets the two clauses sit in one test, which is
  what the ticket asked for. Rejected asserting only in `app/api/notebooks/route.test.ts` for that
  reason, and rejected asserting only against `createNotebookOwnedBy`, which the route bypasses.
- The stub answers with a store name rather than the bare `vi.fn()` the repository's other files use
  - `tests/integration/notebooks.test.ts:31`. A stub resolving `undefined` is an answer Prisma drops
  as an absent field, so a path that created a store *and* wrote the name back would leave the column
  null and both assertions green. Verified: with the resolved value in place that path fails on the
  column, without it it does not.

**Unresolved:**
- Both reviews flagged that `cookie: session=...` on a hand-built `NextRequest` is now written out
  six times across the integration suite - `crossTenantAccess.test.ts:232`, `blobStaysPrivate.test.ts:41`,
  `signInAndOut.test.ts:72` and `:201`, `uploadedPdf.test.ts:77`, and now
  `notebooks.test.ts:122` - and that a shared `signedIn(url, init)` beside `createTestAccount` would
  retire all of them. They change for the same reason and it is real duplication, but retiring five
  pre-existing copies is a five-file change unrelated to this ticket's defect, which no reviewer sees
  the diff of. It belongs in a consolidation ticket of its own.
- A store created by reaching `geminiClient()` directly, past `lib/gemini/fileSearchStore.ts`, is not
  caught by this assertion - it fails on `GEMINI_API_KEY is not set`, which is the fixture accident
  the finding was written against. That is the general fixture rule this ticket puts out of scope.
- The quality review noted US-3.3 is a WHILE-invariant and this pins only the creation moment: a store
  created while *viewing* a sourceless notebook is still held back by nothing but the unmocked client.
  Same defect class one file over, closed by the same deferred fixture ticket; the ticket narrows its
  own contract to creation.
- The mock factory exposes only `createFileSearchStore` rather than all five exports. Nothing in this
  file's import graph reaches the module by another route, and adding four unused stubs against a
  future import is speculative; `deleteNotebook.test.ts:18` mocks partially the same way.
