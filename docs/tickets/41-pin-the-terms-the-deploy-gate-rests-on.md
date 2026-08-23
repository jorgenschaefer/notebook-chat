---
id: 41
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Four terms the deploy gate rests on can each be dropped in silence

## Satisfies
**US-0.1** - *"given a push to `main`, when CI runs, then the full test suite runs … and a failing
test fails the build and blocks the deploy."*

**US-0.3** - *"given the deploy has completed, when the deployer runs the seed script by hand
against the production database - **a documented deploy step, not a build command** … Why by hand:
… running it from the build would also run it on preview deploys."*

Finding from `/trace` over the run to commit 64e4e03, 2026-08-22:

> `deployWorkflow.test.ts` does the hard part well. The suite-before-deploy ordering is pinned at
> `:93`, `continue-on-error` at `:98`, a conditional deploy at `:107`, the gate job at `:125`. What
> it does not read is four terms the criteria rest on just as squarely. Each was changed in turn
> and the suite run.
>
> **Constructed and run** against the migrated `postgres:18` test database, one change at a time,
> `npx vitest run --project unit deployWorkflow.test.ts` unless noted:
>
> | change | file | result |
> | --- | --- | --- |
> | `on: push: branches: [main]` → `on: workflow_dispatch:` | `.github/workflows/deploy.yml:3` | **11 passed** |
> | `vercel deploy --prebuilt --prod` → `vercel deploy` | `.github/workflows/deploy.yml:89` | **11 passed** |
> | `"check"` → `typecheck && lint && test:unit` | `package.json:15` | **11 passed** |
> | `"build"` → `tsx prisma/seed.ts && next build` | `package.json:8` | **1041 passed, whole suite** |
>
> What each one costs:
>
> - **The trigger.** *Given a push to `main`* stops holding. Nothing deploys until somebody presses
>   a button, and the criterion reads as met.
> - **`--prod`.** The deploy lands on a preview URL. US-0.2's *stable public URL* goes with it, and
>   `deployWorkflow.test.ts:47` is `step.run?.includes('vercel deploy')` - despite being named
>   `deploysToProduction`, it matches a bare preview deploy.
> - **`--prebuilt`.** The deploy builds again, so what ships is **not** the artefact the suite ran
>   against and C-4 greped. The spec's reasoning at `docs/notebooklm-mvp.md:211` is explicit that
>   building once and deploying that output is the point.
> - **`check`.** The gate silently stops running the integration layer - every C-1, C-3, C-4 and
>   C-14 test - while every assertion about ordering, `continue-on-error` and conditions goes on
>   passing. This is the sharpest of the four: the gate is still in the right place, gating less.
> - **`build`.** Seeding from the build command is the one thing US-0.3's *why* names as the reason
>   it is by hand - *running it from the build would also run it on preview deploys*, resetting the
>   two seeded accounts a reviewer is signed in as, on every branch push.

**The pipeline is correct today.** `.github/workflows/deploy.yml:3` triggers on a push to `main`,
`:89` is `vercel deploy --prebuilt --prod`, `package.json:15` runs both layers and `:8` is
`next build` alone. There is no new product behaviour to build. What is missing is that four terms
holding two criteria up are read by nothing.

Contract: each of the four changes above fails the suite, and every existing test still passes.

## Preconditions
- Ticket 01 built `.github/workflows/deploy.yml` and `deployWorkflow.test.ts`, which reads the
  workflow as YAML rather than as text.
- Ticket 14 built the ordering and `continue-on-error` assertions at `:93`-`:127`, which are where
  the new ones belong.
- Ticket 15 built the throwaway-database assertions at `:135`-`:143`, the worked example of reading
  a step's own terms rather than only its position.

## Touches
- `deployWorkflow.test.ts` - the `on:` block, which nothing reads yet; the deploy step's flags at
  `:47`; and two assertions over `package.json`'s `scripts`, which no test reads at all.
- Nothing in `lib/`, `app/`, the workflow or `package.json`. All four are correct as they stand;
  each is edited only to drive its case red and is restored.

## Provides
- Nothing later depends on this.

## Out of scope
- **The CI database being a `postgres:18` service container rather than an ephemeral Neon branch.**
  US-0.1 and `docs/notebooklm-mvp.md:211` still say Neon; commit `3f79aa2` replaced it for a
  measured 937 s → 25 s and recorded the cost at `ARCHITECTURE.md:354`. Spec and code disagree and
  **a human has to settle which moves** - it is on the handover list, not in this ticket. Do not
  restore the Neon branch and do not amend the spec here.
- **Amending the spec at all.** A ticket that edits the document its `spec_hash` freezes is a ticket
  that invalidates every other open ticket.
- **Running the workflow, or testing GitHub Actions' own semantics.** These are assertions over what
  the file says, which is all `deployWorkflow.test.ts` has ever claimed and all it can claim.
- **Asserting the whole of `check` or `build` verbatim.** Pin the property - the gate runs both
  layers; the build seeds nothing - not the exact string, or the test becomes a second copy of
  `package.json` that fails on every harmless edit.
- **US-0.3's other half**, that the seed was actually run by hand against production.
  `ARCHITECTURE.md:614` states plainly it was not. That is an execution gap for the deployer, not
  something a test can close.
- **`vercel.json`'s `git.deploymentEnabled`**, which `vercel.test.ts:20` already pins. Its own
  disagreement with the spec is on the handover list.

## Verification
- **RED first, one change at a time.** Apply each of the four changes above, watch the suite stay
  **green**, write the assertion, watch it fail, restore. Four separate reds - a single case over
  all four would pass as soon as one of them was noticed.
- **Read the terms, not the position.** `:93` already pins where the steps sit; what is missing is
  what they say. `:135`-`:143` is the shape: read the step's `run` and assert the term is in it.
- **Fix `deploysToProduction` while you are there.** `:47` matches `vercel deploy`, so it is
  satisfied by a preview deploy; it should require `--prod`, and `--prebuilt` should be its own
  assertion, since they fail differently - one loses the URL, the other loses the artefact.
- **The `package.json` assertions belong beside the workflow's**, in this file, because the property
  they hold up is the workflow's - `npm run check` is what the gate step runs, and `npm run build`
  is what Vercel runs. A test somewhere else would be about `package.json` rather than about the
  gate.
- **`build` is asserted for what it must *not* do.** A `next build` with a seed prepended is the
  case; the assertion is that the build script invokes no seeding, however the seeding is spelt -
  `prisma db seed`, `tsx prisma/seed.ts`, or a `prisma.config.ts` `migrations.seed` hook, which is
  the third door and is worth reading too.

## Record
Commit `aa94d4f`.

**Decisions:**
- The gate's command is read as *the absence of a narrowing* rather than as the presence of each
  layer's name. The first version read the layer names out of `vitest.config.ts` and checked the
  gate ran all of them; it was dropped because `vitest run` handed no filter runs every layer
  whatever they are called, so the config-derived list bought nothing and had to be kept in step
  with a second file to go on meaning anything - `deployWorkflow.test.ts:168`.
- A bare word among vitest's arguments is read as a path filter unless the flag before it is one
  that certainly takes a value. The inverse default - assume a word after any flag is that flag's
  value - was written first and rejected: it let `vitest run --silent unit` past, which is a
  narrowed gate reported as a whole one. This way an unknown value-taking flag costs a false red,
  which is loud, rather than a silent hole, which is the thing this ticket exists to close -
  `deployWorkflow.test.ts:176`.
- A failure caught in the shell is read whatever the catch is written as, except a catch that
  exits nonzero. `|| true` and `|| echo "the suite is red"` cost the same, so reading only the
  first spelling would pin one word rather than the property; but `|| exit 1` fails the step the
  command would have passed, and reading it as hiding a failure would redden the workflow's own
  fail-loud guard - `deployWorkflow.test.ts:146`.
- The build is read for seeding in every command a deployment is built by, not only `build`:
  `vercel.json`'s own `buildCommand`, and npm's `postinstall`, `prebuild` and `postbuild`.
  `prebuild` is the idiomatic place to put something in front of a build, so it is where this
  would be spelt if it were spelt at all - `deployWorkflow.test.ts:200`.
- Seeding is read as the word rather than as a list of spellings, together with the two `prisma
  migrate` subcommands that fire a configured seed hook. The ticket named a `prisma.config.ts`
  `migrations.seed` hook as the third door; asserting that file declares no hook was rejected,
  because a hook there is a local-development convenience and it is the *build* firing it that
  US-0.3 forbids - `deployWorkflow.test.ts:214`.
- Each reader is pinned by cases of its own, following `tests/integration/routeTable.test.ts:245`.
  Without them every alternative in these patterns was deletable with the suite green, since the
  three files they read carry one spelling each.

**Unresolved:**
- **`vercel build --prod` at `.github/workflows/deploy.yml:68` is read by nothing.** Dropping
  `--prod` there leaves the suite green and makes the prebuilt artefact a preview build that the
  deploy step then ships to production. Found by the quality review, and it is the same family as
  `--prebuilt` - what ships is not what was tested. Not fixed: `Touches` names the trigger, the
  deploy step's flags and two `package.json` scripts, and this is a fifth term the ticket was not
  written about. It wants a ticket of its own.
- **A layer deleted from `vitest.config.ts` is not read.** Removing the `integration` project
  leaves the gate's command whole and the suite green, so the gate goes on gating less by a route
  that runs through neither the workflow nor `package.json`. Closing it means asserting the shape
  of the layer split, which is the config's business rather than the gate's, and no version of
  this ticket's design covered it.
- **`vitest run --project unit && vitest run --project integration`** - the same coverage split
  into two commands - reddens the gate. Only the first vitest invocation in the command is read,
  so a run split deliberately across two reads as a narrowed one. A false red on a correct change,
  in the safe direction, and the split is not a spelling anything here uses.
- **A seed script renamed out of the word** - `tsx prisma/bootstrapAccounts.ts && next build` -
  is not read, seeding being read as the word `seed`. Inherent to reading a command as text.
- **`NARROWING_FLAGS`' `(=|$)` anchor and the trigger's `paths-ignore` entry are deletable with
  the suite green** against the files as they stand, and are pinned only by cases. Both are the
  correct way to read a whole flag and a filter under either of its names rather than guesses at a
  future defect.
