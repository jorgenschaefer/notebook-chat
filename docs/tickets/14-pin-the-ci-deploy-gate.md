---
id: 14
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Nothing pins the CI gate that stops a red commit deploying

## Satisfies
Finding from `/trace`, 2026-08-21:

> **US-0.1** — "given a push to `main`, when CI runs, then the full test suite runs against an
> ephemeral Neon branch database, and a failing test fails the build and blocks the deploy."
>
> The behaviour is built and correct. `.github/workflows/deploy.yml` creates a Neon branch per
> run, migrates it, runs `npm run check` against it, and only then runs `vercel deploy
> --prebuilt --prod` and `prisma migrate deploy` — with no `if:` on either, so GitHub skips them
> when an earlier step fails. Nothing in the suite reads that file. Confirmed by mutation:
> adding `continue-on-error: true` to the `npm run check` step and `if: always()` to the deploy
> step left all 85 test files and 904 tests green.
>
> This is the criterion the spec singled out as being claimed by nothing else — "an unattended
> run will not invent a deployment pipeline it was never asked for" — and it is the only thing
> keeping the deployed URL equal to the reviewed code, which two success criteria rest on.

**The behaviour already works.** There is nothing new to build. The gate must be written RED
first, which here means editing `.github/workflows/deploy.yml` to break the ordering — the
`continue-on-error` and `if: always()` edits above are the two that matter — watching the new
test fail, and then restoring the file. A test written green against a workflow that already
passes proves nothing, which is exactly the state this finding is about.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Ticket 01 built `.github/workflows/deploy.yml` with the fixed order the spec's implementation
  decisions describe: build, then throwaway database, then suite, then deploy, then migrate.
- The project already tests deployment configuration this way. `vercel.test.ts` reads
  `vercel.json` off disk and asserts `git.deploymentEnabled.main` is `false` and that every queue
  trigger names a route handler that answers `POST`; `tests/integration/routeHandlers.ts` finds
  the route table on disk rather than listing it. This is that pattern applied to the one
  deployment file it has not yet reached.

## Touches
- A new test over `.github/workflows/deploy.yml`, alongside `vercel.test.ts` at the repository
  root, which is where the other deployment-configuration test already lives.
- The workflow file itself is touched only to drive the test RED, and is restored unchanged.

## Provides
- Nothing later depends on this.

## Out of scope
- **Changing the workflow.** The order it runs in is correct and ticket 01 argued for it at
  length. This ticket pins what is there; it does not redesign it, add jobs, or move steps.
- **Testing what the steps do.** Whether `vercel deploy` deploys or Neon creates a branch is the
  platform's business and not reachable from a test. What is checkable is the shape of the file:
  which step comes before which, and which of them are allowed to fail or to run anyway.
- **A second pipeline, a status check, or a branch-protection rule.** Enforcing the gate outside
  the workflow is a different mechanism for a criterion the workflow already meets.
- **The three outstanding manual checks** (C-8, C-10, US-0.3's deployed half) and **US-12.1**.
  Those need a deployment carrying this code, are written up in `ARCHITECTURE.md`'s
  *Outstanding* section, and are not pinnable by any test.

## Verification
- The test has to fail for a *reason*, not by crashing: a workflow file that cannot be found or
  parsed must fail its own explicit assertion, in the spirit of this suite's existing "without
  which every assertion over it holds vacuously" guards. Assert the file was read and that the
  steps it names were found, before asserting anything about their order.
- Three properties are worth separating, because each is a different way the gate is lost:
  1. the step running `npm run check` comes before the step running `vercel deploy`, and before
     the step running the production migration;
  2. no step at or before `npm run check` carries `continue-on-error: true` — the "Drop the
     throwaway database" step, which deliberately does and runs after the suite, is the reason
     this is worded as *at or before* rather than *anywhere*;
  3. neither the deploy step nor the production-migrate step carries an `if:`, since an `if:` is
     what would make GitHub run it despite a failed predecessor.
- Read the YAML rather than grepping it, so a step reordered inside the file is caught rather
  than a string being present somewhere in it.

## Record
**Commit:** aeb47b0

**Decisions:**
- Added `yaml@^2.9.0` as a devDependency rather than importing the `js-yaml` that ESLint already
  hoists into `node_modules`. Relying on a transitive dependency would break the moment ESLint
  dropped it, and `js-yaml` needs a separate `@types` package that lags its releases, while `yaml`
  ships its own types - `package.json:47`.
- The production migration is located by the connection string it is handed, not by its step name:
  both migration steps run `npm run migrate`, and only production's `DIRECT_DATABASE_URL` comes
  from a repository secret. The ticket named the two steps but not how to tell them apart -
  `deployWorkflow.test.ts:46-50`.
- The gate is looked for inside the single job that runs the suite, rather than across a flattened
  list of every job's steps. Steps stop each other only within a job, so a flattened order would
  assert something that is not true of the pipeline. The cost is that splitting the workflow into
  `test` -> `needs:` -> `ship` jobs would fail the guard loudly even though the gate would still
  hold; that restructuring is out of scope here, and failing on it is the safe direction -
  `deployWorkflow.test.ts:52-54`.
- A step at or before the suite carrying `continue-on-error: false` is explicitly safe, so only a
  value that is not `false` is flagged. Flagging the explicit-safety annotation would fail a sound
  workflow - `deployWorkflow.test.ts:76-83`.
- Any `if:` on the deploy or the production migration is rejected, including the no-op
  `if: success()`. The ticket worded the property as carrying no `if:` at all, and an expression
  there is easy to get wrong, so it is worth a human's attention - `deployWorkflow.test.ts:85-92`.
- Two properties beyond the three the ticket enumerated are pinned, both raised by the code review
  and both squarely within what the ticket calls checkable - which of the steps are allowed to fail
  or to run anyway. A condition on any step at or before the suite would skip it, and a skipped
  step is not a failed step, so the deploy would run against a suite that never ran
  (`deployWorkflow.test.ts:94-101`); and `continue-on-error` on the job itself would leave a red suite
  blocking the deploy but still reporting a green build, which is the other half of US-0.1's "a
  failing test fails the build and blocks the deploy" (`deployWorkflow.test.ts:103-105`).

**Unresolved:**
- The code review found that `run: npm run check || true` swallows the failure at the shell with
  all six tests green. Left standing: any locator that matches a step by its command has this
  property, and pinning the shell text of the command would break on the next legitimate edit to it.
- The review also found that the step locators are substring matches, so a step reading
  `echo would run npm run check` would satisfy them. Same reasoning, and the same acceptable cost.
- This ticket shipped **without a quality review**. The run was instructed to execute the code
  review only, once and with no second round, as a deliberate trade against a deadline. The
  criterion in `Satisfies` is therefore pinned by the suite and by one adversarial code review, but
  nothing independently re-read the criterion against what was built.
