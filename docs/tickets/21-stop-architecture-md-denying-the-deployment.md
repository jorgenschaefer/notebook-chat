---
id: 21
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# ARCHITECTURE.md tells a reviewer the deployed application carries none of this code

## Satisfies
Finding from `/trace`, 2026-08-21 (third pass):

> **US-12.2** — "given the repository, when I open `ARCHITECTURE.md`, then I find the deployment
> topology, the request path for upload and for chat, the trust boundaries, the threat model with
> residual risks, and the changes required at 100× load." The spec's *Manual verification* section
> adds that the three checks CI cannot reach are "run against the deployed application before release and their results recorded in `ARCHITECTURE.md`".
>
> `ARCHITECTURE.md:426-431` opens its *Outstanding* section with a claim that is no longer true:
>
> > **Three are outstanding, including the reviewer's own walk-through of the deployed product.**
> > They need a deployment carrying this code, and there is not one: the pipeline deploys from
> > `main`, and everything from sign-in onwards is still on a branch. Nothing below should be read
> > as evidence that the deployed application does what this document describes — only that the
> > code in this repository does.
>
> Measured 2026-08-21. `origin/main` is at `35efdbb`, which contains every feature commit from
> ticket 02 through ticket 18 — sign-in, notebooks, sources, ingestion, chat, citations, both
> deletions and both documents. GitHub Actions run `32514761092` ran the gate against that commit
> and completed **success** in 3m18s at 18:43 UTC, which means its `vercel deploy --prebuilt
> --prod` and `prisma migrate deploy` steps both ran. A production deployment carrying this code
> therefore exists, and has since roughly three hours before the paragraph above was last read.
>
> The paragraph was written at `a10bd87` (ticket 13), when it was true, and survived two later
> commits that edited the same file — including `35efdbb`, the commit that deployed.
>
> The consequence is specific to the one document a reviewer opens to decide what to trust. It
> tells them the public URL is an empty shell, which would make the whole *Outstanding* list look
> unrunnable rather than merely un-run; and it says the three checks "need a deployment" as though
> waiting on one, when what they need is somebody to run them.

**Nothing about the code is wrong.** This is a factual claim in the reviewer-facing architecture
document that the repository's own history contradicts. There is no behaviour to build and no test
to write RED; the remediation contract applies — the finding is resolved and every existing test
still passes.

## Preconditions
- Ticket 13 wrote `ARCHITECTURE.md`, including its *Manual verification* section with the two
  sub-headings *Run, with results* and *Outstanding, and how to run them*.
- Ticket 01 built `.github/workflows/deploy.yml`, whose gate job deploys only on a green suite.
  That is the mechanism whose success run is the evidence above.

## Touches
- `ARCHITECTURE.md`, the *Outstanding* preamble at lines 426-431 and nothing further than the
  claim requires. The three check procedures below it are correct and stay as they are.

## Provides
- Nothing later depends on this.

## Out of scope
- **Running the outstanding checks.** C-8, C-10, US-0.3 and US-12.1 need a person at a browser
  and a deployment; this ticket corrects what the document says about whether one exists, and
  records nothing about their results. They stay outstanding, and the procedures for them stay
  where they are.
- **Deploying, merging, or pushing anything.** Whether the five commits this branch carries beyond
  `origin/main` should be deployed before the checks are run is a judgement for whoever merges,
  not for this ticket. Say what is deployed; do not change it.
- **Rewriting the rest of the section.** *Run, with results* is accurate — the C-14, US-8.3 and
  US-0.2 entries and the C-10 observation all stand.
- **Naming the deployed URL in the repository.** The spec has it supplied separately
  rather than committed, and `README.md:141-146` says so deliberately.
- **Adding a test that reads `ARCHITECTURE.md`.** Ticket 18 faced the same question over a stale
  README count and left it out; a test asserting what a prose document says about a deployment is
  machinery for one sentence.

## Verification
- The replacement must be true on the day it is written *and* not restale on the next commit,
  which is what put the original wrong. A sentence naming a commit and a run — "a deployment
  carrying `35efdbb` exists; these five commits are not in it" — goes stale the moment the branch
  merges. A sentence that says what is true of any state — that the deployed application is
  whatever `main` last deployed, that these checks have not been run against it, and that whoever
  merges must run them against what is live at that point — does not. Prefer the second.
- Whatever is written, it must still carry the warning the original was for: that nothing in the
  document is evidence about the deployed application's behaviour until somebody runs the checks
  below it. That part was never wrong and is the reason the paragraph exists.
- `npm run typecheck`, `npm run lint` and the unit layer stay green; no test reads this file.

## Record
**Commit:** 424a666
**Decisions:**
- The ticket's *Verification* preferred a state-independent sentence over one naming a commit and a
  CI run. Chose to describe the mechanism rather than its current output — the deployed application
  runs whichever commit `origin/main` was last deployed by the workflow — and rejected naming
  `35efdbb` and run `32514761092`, which would restale on the next merge — `ARCHITECTURE.md:426`.
- Extended the edit one line past `Touches` to `ARCHITECTURE.md:490`, the lead-in to the check
  procedures, which carried the same false premise ("Run these once this branch is on `main`").
  Correcting the claim required it; the three procedures themselves are untouched, as `Touches` says.
- Branch named as `origin/main` rather than `main`, against the document's usage at line 70: local
  `main` is currently a commit ahead of `origin/main` and has not deployed, so the bare name is
  ambiguous about exactly the thing this sentence exists to pin — `ARCHITECTURE.md:427`.
**Unresolved:**
- Both reviews flagged the preserved warning ("Nothing below should be read as evidence that the
  deployed application does what this document describes") as overbroad, since US-0.2 at
  `ARCHITECTURE.md:468` was run against a deployment and C-14 at `:437` against the live Blob store.
  Left as written: the claim is about the deployed application doing *what this document describes*,
  and neither check establishes that — US-0.2 tested a smoke route since removed, and C-14 records
  itself as a property of the store rather than of any deployment. The ticket also states this
  sentence was never wrong and is the reason the paragraph exists.
- Code review noted `docs/tickets/13-document-for-a-reviewer.md:83` still carries the corrected
  claim as an open *Unresolved* item, and tickets 14 and 15 repeat it in their records. Left alone:
  they are historical records of completed runs, outside this ticket's `Touches`, and deleted at
  handover. Worth a glance from whoever accepts the run.
- Code review suggested "runs whichever commit" over the vocabulary the section uses elsewhere
  ("carries this code"). Taken. A further nit preferring `main` to `origin/main` was declined for
  the reason in the third decision above.
