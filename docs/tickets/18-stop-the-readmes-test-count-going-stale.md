---
id: 18
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# The README tells a reviewer a test count the command beside it disproves

## Satisfies
Finding from `/critique`, 2026-08-21:

> **Should-fix — `README.md:73` states a unit-test count that is wrong, on the same line as the
> command that disproves it.**
>
> ```
> DATABASE_URL='postgresql://unused' npm run test:unit   # 613 tests, no database touched
> ```
>
> Run as written, that command reports **623**. Measured 2026-08-21 on `notebooklm-mvp` at
> `01e96f3`: 68 files, 623 tests, all passing.
>
> The number has drifted more than once and in more than one document.
> `docs/tickets/15-pin-the-throwaway-test-database.md:22` records 619 from its own run;
> `docs/tickets/13-document-for-a-reviewer.md:45` records "85 files, 904 tests, 3 skipped" against
> an actual 86 files and 917 tests. The tickets are scaffolding and go when the run is accepted,
> so they do not matter. The README does: it is the reviewer-facing deliverable ticket 13 was
> written to produce, and this is the first command in it a reviewer runs.
>
> A count nothing checks goes stale on the next commit that adds a test, which is every commit.
> The `/critique` report leaves the choice of remedy open: correcting the number puts it right
> until the next change, while dropping it removes a claim that was never load-bearing - a
> reviewer needs to know the layer runs without a database, not how many assertions it makes.
> Pinning it to the suite is a third option and probably not worth the machinery.

**Nothing about the code is wrong.** This is a documentation claim that does not match what the
documented command produces, in the one document written to be read by someone assessing the
system without running it - who will nonetheless run this line.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Ticket 13 wrote `README.md`'s **Running the tests** section, which is where the claim sits.

## Touches
- `README.md`, the **Running the tests** section.
- Whatever else in the same document turns out to carry a countable claim that has drifted. The
  test count is the one this finding measured; check the section's other numbers against what
  the commands actually report rather than assuming only this one moved.

## Provides
- A **Running the tests** section whose claims a reviewer running the commands beside them will
  find to be true.

## Out of scope
- The tickets under `docs/tickets/`, which are scaffolding and are deleted when the run is
  accepted. Their counts are records of what was true when they were written.
- Rewriting the section, the prose around it, or the surrounding limitations. Only the claim
  that does not hold.
- Adding a test that asserts a test count. If that is the remedy chosen, weigh it against a
  count nobody needed in the first place.

## Verification
- Run `DATABASE_URL='postgresql://unused' npm run test:unit` and confirm the README says nothing
  the run contradicts.

## Record
**Commit:** 1262c4f

**Decisions:**
- Dropped the count rather than correcting it — `README.md:73`. The finding offered three
  remedies and left the choice open. Correcting it was rejected on evidence from the finding's
  own lifetime: it measured 623 at `01e96f3` on 2026-08-21, and three commits later the same
  command reports 636, so "623 tests" would have shipped wrong by 13 the day it was written.
  Pinning it to the suite is out of scope by the ticket. What survives — "the unit layer, no
  database touched" — is the part the `DATABASE_URL='postgresql://unused'` flag exists to
  demonstrate, and it cannot drift.
- Left `six files` standing at `README.md:81` while removing the count above it. The ticket
  bounds this to "only the claim that does not hold", and six holds. The finding's argument for
  dropping 613 was that it restales on every commit that adds a test; six changes only when a
  test file starts or stops importing the Prisma client, which is a far narrower trigger, and
  the scale is what makes the failure read like a broken suite. Recorded rather than acted on,
  because it is the same disease treated differently in one paragraph.

**Unresolved:**
- Code review, Should-fix: `six files` at `README.md:81` is a count nothing checks, same as the
  one this ticket removed. Judged acceptable for the reasons in the second decision above; the
  reviewer's own framing was that this is a judgement call, not a factual error.
- Code review, Nit: `README.md:80` says the Prisma client "refuses to be built without a
  connection string". The refusal is this project's own guard at `lib/db/prismaClient.ts:7-8`,
  not Prisma's. Nothing a reviewer runs contradicts it — that guard's message is what the
  failure output shows — and rewriting the surrounding prose is out of scope.

**Process:**
- Shipped without a quality review, a deliberate trade against a deadline made when the ticket
  was dispatched. The code review ran once, adversarially, with a single round of fixes and no
  second round; its Blocker was the false "before a single test runs" clause, fixed in the same
  commit.
- No RED-first cycle ran, because the ticket adds no behavior: the diff is two lines of README
  prose, no test reads `README.md`, and asserting a test count is out of scope by the ticket.
  The contract that applies is the remediation one — the finding is resolved and every existing
  test still passes.
- Verified with `npm run typecheck`, `npm run lint`, and
  `DATABASE_URL='postgresql://unused' npm run test:unit` (70 files, 636 tests, green). The
  integration half of `npm run check` was not runnable here: it needs a throwaway Neon branch and
  a `vercel build --prod` artefact, and the Vercel CLI is not installed. It was equally
  unrunnable at the baseline, and the diff touches only documentation no test reads.
