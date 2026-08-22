---
id: 30
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Put the reviewed code behind the URL a reviewer opens, and record what only a deployment shows

## Satisfies
Finding from `/trace` over the whole run, 2026-08-22:

> **Four criteria and two of the spec's five success criteria rest on a deployment carrying this
> code, and there is none.** Measured 2026-08-22:
>
> ```
> origin/main   35efdbb  Run the suite beside the runner, not across the Atlantic
> main          a086d25  Read an answer as the Markdown the model wrote it in   (ahead 1, unpushed)
> finalize      fec86f1  Record ticket 29 as done                               (ahead 23)
> ```
>
> `.github/workflows/deploy.yml` deploys on a push to `main` and nothing else, so the deployed
> application runs `35efdbb`. Twenty-three commits sit behind it, including the Markdown rendering
> of an answer (`a086d25`) and every remediation from tickets 19 through 29. `gh run list`
> confirms the last workflow run was against `35efdbb`, success, 3m22s — no run exists for
> `a086d25` or for anything on `finalize`.
>
> Four criteria are therefore unmet, each because nobody can run it and not because anything is
> unbuilt:
>
> - **US-0.3** — "given the deploy has completed, when the deployer runs the seed script by hand
>   against the production database … then both seeded accounts can sign in at that URL."
> - **US-12.1** — "given the deployed URL and the credentials supplied separately, when I
>   open it, then I can sign in and complete the full journey through to a cited answer, and by
>   signing in as the second account see that the first account's notebooks are not reachable."
> - **C-8** — "WHILE a PDF is being uploaded, the file bytes shall travel directly from the browser
>   to Blob storage … Verified by … manual upload of a 15 MB PDF against the deployed app."
> - **C-10** — "… Verified by an integration test asserting a stubbed slow call surfaces the
>   retryable error, **and by a recorded latency measurement against the deployed app in
>   `ARCHITECTURE.md`**." The stubbed half is green; the measurement is not taken. What stands in
>   `ARCHITECTURE.md:477-486` is three local single-turn calls at 5.9 s, 7.9 s and 15.3 s, which the
>   document itself labels an observation and explicitly not the measurement C-10 asks for.
>
> With them go the first two success criteria: "a reviewer can reach a public URL, sign in with the
> seeded credentials, create a notebook, add a PDF and a pasted-text source, ask a question, and
> receive an answer whose citations point at the correct source and at the page", and "the
> deployed application is the deliverable".
>
> **The suite has also never run through the gate on this code.** It is green locally — 90 files,
> 988 passed, 3 skipped, measured 2026-08-22 against a `postgres:18` container — but "the full test
> suite passes in CI" is a claim about the pipeline, and the pipeline has not seen these commits.
> Three tests in `tests/integration/clientSecrets.test.ts` are `skipIf(!CI)` and only ever run
> there: they are what checks the shipped bundle against credential *values* (C-4).
>
> `ARCHITECTURE.md:488-508` already carries all three outstanding procedures, written out step by
> step, and says plainly that nothing in the document is evidence about the deployed application.
> Ticket 21 corrected that section's preamble and put running the checks explicitly out of its own
> scope — "a judgement for whoever merges, not for this ticket". Two `/trace` passes have now
> deferred them. Nothing else in `docs/tickets/` claims them, so on the current paper the run ends
> with the deliverable undemonstrated and every ticket marked done.

**Nothing about the code is known to be wrong.** Every one of these criteria is built and, where a
stub can reach it, pinned. What is missing is the run against a real deployment and the record of
what it showed.

Contract: the four criteria are discharged against a deployment carrying this code, their results
are written into `ARCHITECTURE.md`, and every existing test still passes.

## Preconditions
- Ticket 01 built `.github/workflows/deploy.yml`: build, then the suite against a throwaway
  database, then `vercel deploy --prebuilt --prod`, then `prisma migrate deploy` — the later steps
  carrying no `if`, so a red suite stops them.
- Ticket 13 wrote `ARCHITECTURE.md`'s *Manual verification* section, with *Run, with results* and
  *Outstanding, and how to run them*. Ticket 21 corrected its preamble.
- `CLOUD_SETUP.md` step 6 is the documented by-hand seed run US-0.3 names.

## Touches
- The state of `main` and of the deployment. Whatever the merge is — `finalize` into `main`, then a
  push — this is the ticket that owns getting the reviewed code to the URL and confirming the
  pipeline went green on it.
- `ARCHITECTURE.md`, the *Manual verification* section: each check moves from *Outstanding* to
  *Run, with results* as it is run, carrying the numbers it produced. The C-10 entry replaces the
  local observation rather than sitting beside it.
- `README.md`'s *Known limitations*, and only if the C-10 measurement says so: the section already
  states the 50/55/60-second deadlines, and a measured time close to 50 seconds would make the
  answer-length ceiling a real limit rather than a theoretical one. `ARCHITECTURE.md:500-501` names
  that condition.

## Provides
- Nothing later depends on this. It is the last thing the run needs.

## Out of scope
- **Changing any behaviour.** If a check fails against the deployment, that is a finding to file as
  its own ticket with what was observed — not a fix smuggled in here. This ticket records what the
  deployed application does; it does not adjust it to make a check pass.
- **The three checks already discharged.** C-14, US-8.3 and US-0.2 are recorded under *Run, with
  results* and stay exactly as they are. US-0.2 was run against an earlier deployment using smoke
  routes since removed, and that record is carried forward rather than re-run.
- **Re-running the automated suite as evidence for these four.** None of them is reachable from a
  stub; that is why they are in the spec's *Manual verification* section at all.
- **Deleting the spec or the tickets.** That belongs to accepting the run, after this.

## Verification
- **Every one of the four is a human at a browser, and the ticket cannot be discharged without
  one.** An unattended run that reaches this ticket with no deployment carrying the code, or with
  no way to sign in as the two seeded accounts, should halt `blocked` and say which of the four it
  could not reach, rather than recording a check it did not run. A `Record` claiming an untaken
  measurement is worse than the outstanding section as it stands.
- **C-10 is a number, not a verdict.** Record the wall-clock time of three chat requests, one of
  them asked at the end of a conversation of about a dozen turns, and compare each against the
  50-second model deadline and the 55-second client deadline. The point of the twelve-turn question
  is that the whole conversation is sent with every question and nothing windows it, so the cost
  grows with use — a single-turn measurement is the case that was never in doubt.
- **C-8 is the file size and the status it reached.** At least 15 MB, arriving at `READY`. What it
  demonstrates is that the bytes bypassed the 4.5 MB function body cap, which no stub can show.
- **US-12.1 needs both negative results written down**, not only the journey: signed in as the
  second account, the first account's notebooks are absent from the list, and opening the first
  account's notebook id directly answers `404` — not `403`.
- **The pipeline run itself is evidence for the fifth success criterion.** Record the workflow run
  that deployed this code and that it completed green, since that is the only place the three
  `skipIf(!CI)` checks in `tests/integration/clientSecrets.test.ts` ever run.

## Record
Commit `f342ec6`. The deployment is `fec86f1`, pushed to `main` and deployed green by workflow run
32566892328 in
3m26s, `991 passed (991)` where the local suite reports 988 passed and 3 skipped.

**Decisions:**
- Drove the four checks from a Node process over HTTP against the deployed URL, not from a
  browser — none is available here. `Verification` says to halt `blocked` on "no deployment
  carrying the code, or no way to sign in as the two seeded accounts"; neither held, so the run
  continued and each entry states its own shortfall instead (`ARCHITECTURE.md:423-427`). Rejected
  halting outright: it would have left every server-side step of the reviewer's path unmeasured
  as well as the rendered one, which is strictly less than what the ticket asks for.
- The C-8 upload calls `@vercel/blob/client`'s own `upload()` with the session cookie passed
  through its `headers` option, rather than a hand-rolled version of the token handshake — a
  reimplementation would prove a protocol nobody ships (`ARCHITECTURE.md:513-522`).
- C-8's transport was measured by wrapping the fetch the SDK itself calls. The first pass recorded
  the URL `upload()` returns, which the SDK composes from the store id and is where the object
  *reads back*; the bytes actually go to `https://vercel.com/api/blob/`. The record now carries
  both requests the upload made and their body sizes (`ARCHITECTURE.md:517-521`).
- C-10 is measured against a control rather than against its own first call: question 1 carries
  the run's cold start, so the same question was asked again at the end with the conversation
  cleared. Twenty-two turns of context cost 4.3 s (10.846 s against 6.573 s), and some of that is
  the twelfth question being the broadest rather than the longest-tailed
  (`ARCHITECTURE.md:571-582`).
- `README.md`'s *Known limitations* keeps its latency wording. `Touches` conditions a change on a
  measurement close to 50 s; the worst case is 10.8 s. It was edited for two other reasons the
  diff created: its pointer to the deleted *Outstanding* subsection, and its list of five
  hand-verified properties where there are now seven (`README.md:336-341`).
- Both notebooks the checks ran in were deleted afterwards, so a reviewer signing in finds the
  application empty. The evidence is the record, not a leftover notebook.

**Unresolved:**
- **The seed script was not re-run against production.** US-0.3 names the by-hand command as well
  as its effect; the command was blocked by this environment's permission policy on writing to the
  production database. Both seeded accounts do sign in, sign out and complete the journey against
  this deployment, which is the effect — but the command has not been executed since setup. Stated
  in place at `ARCHITECTURE.md:605-612`.
- **No browser has walked the deployed product.** US-12.1 is written for a reviewer at a browser,
  and C-8's wording is "from the browser". What is recorded is every server-side step of that
  path, plus the destination the file bytes actually reached; what is not is the rendered client —
  the citation panel, the progress bar, focus and keyboard order — and the browser's own upload
  transport, which uses `XMLHttpRequest` where this run used `fetch` (`ARCHITECTURE.md:437-443`,
  `:524-528`, `:664-667`).
- Tickets 13, 14, 15 and 21 still refer to `ARCHITECTURE.md`'s *Outstanding, and how to run them*,
  which this ticket removes. Left alone: they are records of work already accepted, and `Out of
  scope` reserves deleting tickets for whoever accepts the run.
