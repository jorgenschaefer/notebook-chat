---
id: 13
status: done
depends_on: [12]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Give a reviewer the architecture and setup documents

## Satisfies
- **US-12.1** - the deployed URL and supplied credentials complete the full journey, and the second account cannot reach the first's notebooks
- **US-12.2** - `ARCHITECTURE.md` carries the topology, the upload and chat request paths, the trust boundaries, the threat model with residual risks, and what changes at 100x load
- **US-12.3** - `README.md` carries setup, the variables, how to run the tests, which accounts exist and where their passwords came from, and the stated limitations

## Preconditions
- Every prior ticket. This one describes the system that now exists, so it must be written last or it describes an intention.

## Touches
- `README.md`, which already carries the scope, the auth and ingestion decisions, and the known limitations, and now needs the setup and test-command sections it defers. Check its claims against what was built rather than assuming they still hold - it was written before the code.
- `CLOUD_SETUP.md`, which is already written and should be referenced rather than duplicated.

## Provides
- `ARCHITECTURE.md`, the document the fourth success criterion names.

## Out of scope
- Restating the specification. `ARCHITECTURE.md` is for a reviewer who will not read `docs/notebooklm-mvp.md`; a summary of the spec is not an architecture document.
- Re-deriving the decisions already recorded in `README.md`. Link them.
- Any code change. If writing this reveals a defect, that is a finding for `/trace` or a new ticket, not a fix smuggled into a documentation ticket.

## Verification
- **The manual checks are run here and their results recorded in `ARCHITECTURE.md`.** The spec's Manual verification section names three: the 15 MB upload against the deployed application (C-8), the unauthenticated fetch of a stored Blob object (C-14), and the chat latency measurement against the 60-second `maxDuration` (C-10). Two more arrive from earlier tickets with no other home: the queue round-trip observed in the runtime logs (US-0.2, ticket 01) and the seeded accounts signing in at the deployed URL (US-0.3, ticket 03). Also confirm here that an unanswerable question is declined rather than answered from general knowledge (US-8.3), which no stubbed test can show. None of the five can run in CI, and without a named owner they go quietly unrun.
- US-12.1 is a manual walk-through of the deployed application as both seeded accounts, not an automated test. The automated half of the tenancy claim is ticket 04's cross-tenant test.

## Record
**Commit:** `c43e9da`

**This ticket shipped without a quality review.** Only the code review was run, once, at the
operator's instruction as a deliberate trade against a deadline - so nothing independently
checked that what was built is what US-12.1, US-12.2 and US-12.3 asked for, beyond the code
review's own coverage check. The same trade was taken on ticket 12.

**Nothing was built with TDD, because nothing was built.** `Out of scope` forbids any code
change, and the diff is three markdown files. The verification command was green before the work
and after it: 85 files, 904 tests, 3 skipped.

**Three of the six manual checks are discharged; three are not.**

- **C-14** and **US-8.3** were run for the first time here, against the real private Blob store
  and the real Gemini API, and their results are in `ARCHITECTURE.md`. Both are properties of a
  service rather than of a deployment, which is what made them runnable from a branch.
- **US-0.2** was discharged on ticket 01 against the deployed application; that record is
  carried forward rather than re-run, since the smoke routes it used are gone.
- **C-8**, **C-10** and **US-0.3** need a deployment carrying this code, and there is none: CI
  deploys from `main`, and everything from ticket 02 onwards is on this branch. Each is written
  out in `ARCHITECTURE.md` with the exact procedure, and the section says plainly that nothing
  in it is evidence about the deployed application.
- A **partial observation towards C-10** came free with the US-8.3 run: three single-turn model
  calls at 5.9 s, 7.9 s and 15.3 s. Recorded as an observation, explicitly not as the
  measurement C-10 asks for.

**Decisions**
- Where `README.md` already argues a residual risk out, `ARCHITECTURE.md` names the risk and
  links it rather than repeating the reasoning. Five of them had been written out in full and
  were cut back after the code review; the criterion asks the document to carry the residual
  risks, and the ticket forbids re-deriving what `README.md` records - `ARCHITECTURE.md:302`.
- `README.md`'s test section keeps the two commands a reader runs and hands the integration
  recipe to `CLOUD_SETUP.md`. Rejected repeating the three-line recipe, which existed in both
  files after the first draft and would have drifted - `README.md:81`.
- The manual checks that could not be run are written up as procedures inside
  `ARCHITECTURE.md` rather than filed as a new ticket. They are what the reviewer's own
  walk-through consists of, so the document a reviewer opens is where they belong -
  `ARCHITECTURE.md:463`.
- Two stale claims in `CLOUD_SETUP.md` were corrected rather than left: the queue block named a
  topic and consumer path that no longer exist, and the delivery cap was attributed to an SDK
  callback rather than to the consumer. Not in `Touches` as things to change, but a setup guide
  that names a route which is not there is worse than one that says nothing -
  `CLOUD_SETUP.md:196`.

**Unresolved**
- **US-12.1 is not established.** It is a walk-through of the deployed application, and the
  deployment does not carry this code. The criterion becomes true when this branch reaches
  `main` and the checks in `ARCHITECTURE.md`'s **Outstanding** section are run; until then the
  ticket is done and the criterion is not. Whoever accepts this run has to decide whether that
  deferral is acceptable - it is the same shape as ticket 03's undischarged half of US-0.3, but
  this ticket granted no exemption for it.
- **`ARCHITECTURE.md` describes the code, not the running system.** Every claim in it was
  checked against the source by the code review and by this run, and none of it against a
  deployment. The three outstanding checks are exactly the gap.
- **The C-14 check was run against the shared Blob store, not a separate one.** The store is
  connected to all three Vercel environments, so it is the store production writes to - which is
  what makes the result meaningful, and also means a throwaway object briefly existed in it. It
  was deleted, and its deletion was confirmed by reading the pathname back.
