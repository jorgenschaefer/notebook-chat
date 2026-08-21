---
id: 15
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Nothing pins that CI runs the suite against the throwaway database rather than production

## Satisfies
Finding from `/trace`, 2026-08-21 (second pass):

> **US-0.1** — "given a push to `main`, when CI runs, then the full test suite runs against an
> ephemeral Neon branch database, and a failing test fails the build and blocks the deploy."
>
> Ticket 14 pinned the second half — the gate that stops a red commit deploying. The first half
> is still unpinned. `.github/workflows/deploy.yml` creates a Neon branch per run and hands the
> `npm run check` step that branch's two connection strings, which is correct. Nothing in the
> suite reads which strings that step is handed. Confirmed by mutation: rewriting the suite
> step's `env:` from
> `DATABASE_URL: ${{ steps.test_database.outputs.db_url_pooled }}` /
> `DIRECT_DATABASE_URL: ${{ steps.test_database.outputs.db_url }}` to
> `${{ secrets.DATABASE_URL }}` / `${{ secrets.DIRECT_DATABASE_URL }}` left every test green —
> 619 unit tests and 291 integration tests, both projects, nothing failed.
>
> What that mutation describes is CI running the integration suite against **production**. That
> suite creates and deletes accounts, notebooks, sources, messages and citations, and several of
> its files count rows and assert on totals; `seedUsers.test.ts` runs the seed script itself.
> Pointed at production it would destroy the two seeded accounts a reviewer signs in with, and
> `vitest.config.ts`'s `fileParallelism: false` note — "several of them count rows and seed
> accounts" — is the reason it would also go red in confusing ways rather than failing cleanly.
> The blast radius is the deployed product, and the only thing standing between the pipeline and
> it is two lines of YAML nothing checks.

**The behaviour already works.** There is nothing new to build. The test must be written RED
first, which here means editing `.github/workflows/deploy.yml` to hand the suite a connection
string from `secrets.` instead of from the throwaway branch, watching the new test fail, and then
restoring the file. A test written green against a workflow that already passes proves nothing,
which is exactly the state this finding is about.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Ticket 01 built `.github/workflows/deploy.yml` with the fixed order the spec's implementation
  decisions describe: build, then throwaway database, then suite, then deploy, then migrate.
- Ticket 14 built `deployWorkflow.test.ts` at the repository root. It already parses the workflow
  with `yaml`, finds the gate job as the one whose steps run `npm run check`, and locates the
  suite, deploy and production-migration steps by what they run and what they are handed. Its
  `migratesProduction` predicate already distinguishes the two migration steps by whether their
  `DIRECT_DATABASE_URL` comes from `secrets.` — which is the same distinction this ticket needs,
  read the other way round.

## Touches
- `deployWorkflow.test.ts`, which gains assertions about what the suite step is handed. This is
  the file that already owns the shape of this workflow; a second file over the same YAML would
  split one subject in two.
- The workflow file itself is touched only to drive the test RED, and is restored unchanged.

## Provides
- Nothing later depends on this.

## Out of scope
- **Changing the workflow.** The steps and their order are correct and were argued for in ticket
  01. This ticket pins what is there; it does not redesign it, rename steps, or add jobs.
- **Asserting that Neon actually created a branch, or that the branch was dropped.** Whether the
  action provisions anything is the platform's business and unreachable from a test. What is
  checkable is the shape of the file: that a step creates the throwaway database, and that the
  suite step is handed *that* step's outputs.
- **Widening the rule to every step.** The production-migrate step is *supposed* to be handed a
  `secrets.` connection string — that is how ticket 14's `migratesProduction` finds it. A rule
  phrased as "no step may name `secrets.DIRECT_DATABASE_URL`" would contradict the test beside it.
- **The three outstanding manual checks** (C-8, C-10, US-0.3's deployed half) and **US-12.1**.
  Those need a deployment carrying this code, are written up in `ARCHITECTURE.md`'s *Outstanding*
  section, and are not pinnable by any test.

## Verification
- Fail for a *reason*, not by crashing, as the tests already in this file do: assert the
  throwaway-database step was found before asserting anything about what refers to it, in the
  spirit of the existing "without which every assertion over it holds vacuously" guards.
- Two properties are worth separating, because each is a different way the guarantee is lost:
  1. a step before the suite creates the throwaway database — locate it by the `id` the suite
     step's `env:` refers to rather than by its display name, since the name is prose and the
     `id` is the reference that actually binds them;
  2. both connection strings the suite step is handed come from that step's outputs, and neither
     comes from `secrets.` — which is what the surviving mutation changed.
- Read the parsed YAML rather than grepping the file, so a value moved to another step is caught
  rather than a string being present somewhere in it.

## Record
**Commit:** 70b669f
**Decisions:**
- The ticket says to locate the throwaway-database step by the `id` the suite refers to, which
  binds the two but does not say what makes that step a *database*. Chose the action it runs,
  `neondatabase/create-branch-action`; rejected its display name, which is the prose the ticket
  rules out, and rejected accepting any step with the right `id`, since a `run:` step echoing a
  production string into `$GITHUB_OUTPUT` under that id would then pass —
  `deployWorkflow.test.ts:60`.
- Pinned a fourth property the ticket does not name: the suite's `run:` line may name no secret
  either. The code review demonstrated that
  `run: DATABASE_URL=${{ secrets.DATABASE_URL }} npm run check` left the other three assertions
  green, and a shell prefix overrides the `env:` block above it — so the finding's blast radius is
  the one this ticket exists to close, reached by an edit it did not cover —
  `deployWorkflow.test.ts:158`.
**Unresolved:**
- Review nit: the tests pin *which step* each connection string comes from, not *which output* —
  swapping `db_url_pooled` and `db_url`, or naming an output that does not exist, keeps them
  green. Left standing: both fail loudly in CI (Prisma Migrate refuses the pooler; a missing
  output expands to an empty string), neither can reach production, and the ticket's property is
  that the strings come from that step's outputs.
- Review nit: a non-string value in the suite's `env:` (a YAML number) throws at module load
  rather than failing a test. Left standing: the parsed workflow is typed
  `env?: Record<string, string>` and the pre-existing `migratesProduction` predicate carries the
  same exposure, so guarding this one field would not make the file safe and would read as
  inconsistent — `deployWorkflow.test.ts:52`.
- **This ticket shipped without a quality review**, by instruction: a deliberate trade against a
  deadline. The code review ran once, with no second round over its fixes. What normally checks
  that the right thing was built rested here on the ticket's own contract — that the surviving
  mutation now fails — which was verified by re-running that mutation and two others after the
  fixes landed.
