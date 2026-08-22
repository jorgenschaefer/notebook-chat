---
id: 24
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# The sign-in tests leave rate-limit counters behind, and the eleventh run against one database goes red

## Satisfies
Finding from `/trace` over the whole run, 2026-08-22, found by running the suite repeatedly
against one database while mutation-testing it.

> **`tests/integration/signInAndOut.test.ts:63` — `removeTestData` cleans the rate-limit counters
> by matching the subject, and two of the subjects this file creates do not match.**
>
> ```ts
> await prisma.rateLimitCounter.deleteMany({
>   where: {
>     OR: [{ subject: { endsWith: testDomain } }, { subject: { startsWith: '198.51.100.' } }],
>   },
> })
> ```
>
> The `failedSignInsPerEmail` counter is keyed by the submitted email string, whatever that string
> is — which is exactly what **C-5** requires, so that a `429` is not an account-enumeration
> oracle. The test at `signInAndOut.test.ts:122`, *"reaches no account by resembling one"*,
> deliberately submits four strings that are not the account's address:
>
> | submitted | matched by the cleanup? |
> | --- | --- |
> | `%@sign-in-test.invalid` | yes — ends with the domain |
> | `reviewe_@sign-in-test.invalid` | yes |
> | `%` | **no** — ends with nothing |
> | `REVIEWER@SIGN-IN-TEST.INVALID` | **no** — `endsWith` is case-sensitive in Postgres |
>
> Both survive `afterEach`. Each run of the file adds one attempt to each, into the fixed
> 15-minute window the counter is aligned to. `failedSignInsPerEmail` allows ten.
>
> **Failure scenario, reproduced.** Against a database that has run this file ten times inside one
> 15-minute window, the eleventh run answers the `%` attempt `429` instead of `401`:
>
> ```
> AssertionError: %: expected 429 to be 401
>  ❯ tests/integration/signInAndOut.test.ts:131
> ```
>
> Confirmed by running the file three times from empty and reading the table — `%` and
> `REVIEWER@SIGN-IN-TEST.INVALID` each at `attempts = 3`, and nothing else left behind — then
> setting `%` to 10 and running once more, which fails as above.
>
> **Why it matters beyond the annoyance.** CI creates the database per run, so this can never fire
> there, and *"the full test suite passes in CI"* stays true. What it makes false is the weaker
> promise a developer actually relies on: that the suite passes when they run it. `README.md:70`
> tells a reader to run the suite against a Neon branch of their own, which is a database that
> persists across runs. Someone iterating on a change — the ordinary case — hits this on their
> eleventh run within a quarter of an hour and reads it as a regression they just introduced, in
> the one test file whose subject is account enumeration.
>
> The other integration files that touch this table delete by `scope`
> (`addSource.test.ts:32`, `chat.test.ts:78`), which cannot miss a subject. This file is the only
> one that narrows by subject, and it is also the only one whose subjects are arbitrary strings
> rather than ids it minted.

**The behaviour under test is correct and stays correct.** Nothing in `lib/` or `app/` is wrong:
the counter is keyed by the submitted string because C-5 says it must be, and the `429` on the
eleventh attempt is the limit working. What is wrong is that the test does not clean up after
itself, so the file's own history changes its result.

## Preconditions
- Ticket 03 built `tests/integration/signInAndOut.test.ts` and its `removeTestData` helper.
- Ticket 03 built the `failedSignInsPerEmail` and `failedSignInsPerClientAddress` limits in
  `lib/auth/signIn.ts`, and `lib/rateLimit/` behind them.

## Touches
- `tests/integration/signInAndOut.test.ts` — the cleanup between tests, and nothing else in it.

## Provides
- Nothing later depends on this. It restores a property the suite already claimed.

## Out of scope
- **Changing how the counter is keyed.** C-5 requires the submitted email string, and keying it
  by anything else is the enumeration oracle that constraint exists to remove.
- **Changing the limits, the window, or the epoch-aligned window start.** The fixed window is a
  recorded decision (`lib/rateLimit/rateLimit.ts:61`); this ticket is about a test's cleanup.
- **A global truncation of `RateLimitCounter` in a shared setup file.** The integration project
  runs `fileParallelism: false` today, but a setup that empties a table every other file also
  writes to is a coupling between files, not a fix to this one. Clean what this file made.
- Widening `removeTestAccounts` or the other files' cleanups. They do not have this defect.

## Verification
The test is written RED first, which here means **watching the existing suite fail before the fix
and pass after it** — there is no new behaviour to drive out. Establish RED by leaving the counters
behind deliberately:

1. Empty `RateLimitCounter`.
2. Run `signInAndOut.test.ts` once. Read the table: the two unmatched subjects are there.
3. Set the `%` counter's `attempts` to 10 and run again. *"reaches no account by resembling one"*
   fails with `expected 429 to be 401`.
4. Fix the cleanup. Repeat 1–3: after step 2 the table is empty, so step 3 has nothing to raise
   and the file passes.

Add an assertion that pins it rather than leaving the recipe in a ticket that will be deleted:
after the file's cleanup runs, no counter row remains for any subject this file submitted. That is
what fails if a later test adds a fifth resemblance the cleanup does not match — which is the way
this recurs.

## Record
**Commit:** 70977c0

**Decisions:**
- Cleaned by scope rather than by subject, which meant exporting the two limits from
  `lib/auth/signIn.ts:28,35` under the names the sibling limits already use - one line beyond
  this ticket's `Touches`. Rejected two subject-keyed alternatives first: a pattern widened to
  the awkward literals, which has to be kept in step with every string the tests send; and
  recording each submitted string as it was sent, which two rounds of review broke - it cannot
  clear what an interrupted run left, and the string submitted is not the string the counter is
  keyed by, since the route trims an email (`app/api/auth/sign-in/route.ts:55`) and maps a
  non-IP address to `unknown` (`lib/http/clientAddress.ts:23`). Deleting by scope has neither
  problem and cannot miss a subject - `tests/integration/signInAndOut.test.ts:109`.
- The check the tests read the table through picks rows by subject where the cleanup picks them
  by scope, so the two must agree rather than restate each other; it is confined to the sign-in
  scopes, because a row of another scope is not this file's to delete and would fail the check
  for ever - `tests/integration/signInAndOut.test.ts:81`.

**Unresolved:**
- Review asked for an assertion in `nextAddress` that `attemptNumber` stays under 256, since
  `198.51.100.256` is not an IP and would be counted against the shared `unknown` subject. Left
  out: the file makes 22 addresses per run, and the scope-wide cleanup clears an `unknown`
  counter anyway, so nothing leaks if it ever happens.
- Review flagged that the first pinning test calls `removeTestData` mid-test, which also deletes
  the account `beforeEach` created. Kept: the test exists to observe what the file's real cleanup
  leaves, and a narrower stand-in would pin something other than what runs in `afterEach`.
- The `%` and upper-case counters this file left behind before the fix are not cleared by
  anything here on a database that already holds them from an old window - but they are inert,
  since a counter only refuses attempts inside its own fifteen-minute window, and the first
  cleanup of the next run removes them.
- The round-two review findings were fixed and verified by mutation (the rejected subject-keyed
  design, a dropped scope, the old pattern, and a foreign row of another scope) rather than by a
  third review round.
