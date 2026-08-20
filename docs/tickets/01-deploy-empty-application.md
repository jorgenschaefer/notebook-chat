---
id: 01
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 2925f3917363
---

# Deploy an empty application from main with its tests gating the deploy

## Satisfies
- **US-0.1** - CI runs the suite against an ephemeral Neon branch database, and a failure blocks the deploy
- **US-0.2** - a stable public URL, every variable server-side, and a queue message observed reaching the consumer
- **C-4** - no secret value appears in the client bundle

## Preconditions
- The cloud accounts described in `CLOUD_SETUP.md` already exist and are wired: the GitHub repository, the Neon project and its API key, the Gemini key, the Vercel project, a **private** Blob store connected to it, and the five repository secrets. None of this can be created from code. If any is missing, halt `blocked` rather than working around it.

## Touches
- Nothing. The repository holds only documentation.

## Provides
- A Next.js App Router application in TypeScript, with Tailwind and shadcn/ui initialised on the neutral palette the spec's Design section names.
- **A public landing page at `/`.** It is a page rather than a route handler, so ticket 03's route-table test never enumerates it; C-3 exempts it as a matter of product behaviour, not as a test exemption.
- Prisma pointed at Neon through the pooled connection string for the application and the unpooled one for migrations, with a migration each later ticket extends as it adds models.
- A Vitest setup with two layers later tickets write into: unit tests beside their subject, and an integration layer that runs against a real Neon branch database.
- **A GitHub Actions workflow that builds, tests, deploys, then migrates, in that order**: `vercel pull` and `vercel build --prod` first, so the production bundle exists; then create a Neon branch, migrate it, run the suite against it (C-4's grep reads that already-built bundle rather than building its own), and drop the branch; then, *only on a green suite*, `vercel deploy --prebuilt --prod`; then `prisma migrate deploy` against production.
  **Migrations are a workflow step, not a build command.** The usual Vercel placement — `prisma migrate deploy && next build` — reshapes production before the suite has run, which under this ordering means a red build has already changed the schema. They also run over `DIRECT_DATABASE_URL`, because Prisma Migrate cannot use a transaction pooler. Against the test branch that string comes from the branch action, which emits pooled and unpooled; against production it comes from the `vercel pull` the workflow already ran for the build, which writes the project's environment to `.vercel/.env.production.local`. Do not add a sixth repository secret for a value that is already there.
  Migrating after the deploy leaves a brief window where new code is live against the old schema. That is a deliberate trade at two seeded accounts, not an oversight; it is the reason the spec names the ordering rather than leaving it to the build command. Building before testing is deliberate - it is what lets C-4 assert against the artefact that actually ships, and it costs nothing because the same build is the one deployed.
- **`git.deploymentEnabled: { main: false }` in `vercel.json`**, which is what makes US-0.1 true: with automatic deploys on, a push deploys immediately however the workflow is written. It is a config property, not a dashboard action, so this ticket owns it. Discharge it by observing that a push to `main` produces exactly one production deployment and that its source is the workflow.
- A proven queue publish-and-consume path on a **`smoke` topic**, kept deliberately separate from the `ingest-source` topic ticket 05 owns: `@vercel/queue`, a publisher at `app/api/smoke/publish/route.ts`, and a consumer at `app/api/queues/smoke/route.ts` declared through a `queue/v2beta` trigger in `vercel.json`.
  **All of it is temporary.** Ticket 05 deletes both routes and the trigger entry. Ticket 03's route-table test exempts the publisher by name until then, because it is unauthenticated and would otherwise fail that test the moment it is written.
- A test that greps the production client bundle for every secret env var name and asserts no match, which keeps holding as later tickets add code.

## Out of scope
- Every feature. No auth, no schema beyond what Prisma needs to connect and migrate, no UI past whatever the smoke route needs.
- The ingestion consumer, the ingestion topic's message shape, and any `Source` model. Ticket 05 owns all of it; building it here would be guessing at a shape that ticket defines.
- `ARCHITECTURE.md` - ticket 13.
- Any `maxDuration` setting. The chat route does not exist yet; ticket 08 sets it.

## Verification
- **This ticket is built on the `notebooklm-mvp` branch, and its two criteria discharge on `main`.** The workflow triggers on pushes to `main`, so neither US-0.1 nor US-0.2 can be observed from the branch. Build and commit everything here - the workflow, `vercel.json`, the smoke path - then merge to `main` and observe the first run there: the suite gating the deploy, and the queue message reaching the consumer. **Being unable to observe them from the branch is expected and is not a halt.** Halt `blocked` only if the run on `main` fails - above all if Queues does not deliver to the push consumer, which is the outcome that sends the ingestion design back to `/discovery` rather than forward.
- US-0.2's round trip must be observed **against the deployed application**, not against `vercel dev`. The consumer has no public URL, so the evidence is its invocation in the Vercel runtime logs; quote that line into this ticket's `Record`, and ticket 13 lists it among the manual checks. Whether Vercel Queues delivers to a push consumer on this account is the one unknown the whole ticket order exists to surface, and a local run does not answer it. If it cannot be made to work, halt `blocked`: there is deliberately no synchronous fallback, and tickets 05 through 12 all rest on it.
- C-4's grep runs over the production build output the workflow already produced, not the dev server and not a build the test triggers itself.

## Record
**Commit:** `861802e`, with `1f4766a` pinning the framework preset the deploy turned out to need.

**US-0.1 — a failing test blocks the deploy.** Demonstrated by the runs that failed: on each of
them `Deploy the bundle the suite ran against` is reported skipped, never attempted. The green run
reached it only after `Typecheck, lint and run the suite` passed. Automatic production deploys are
off via `git.deploymentEnabled`, so the workflow is the only thing that deploys.

**US-0.2 — a published message reaches the consumer.** `POST /api/smoke/publish` on the deployed
application answered `202` with `publishedAt=2026-08-20T18:05:33.112Z`, and the runtime log carries:

    smoke message arrived: messageId=1C-1M1Uwtb5wCA0SNNCaGzInAnZFvFE7lkw
      publishedAt=2026-08-20T18:05:33.112Z deliveryCount=1

on `/api/queues/smoke`, status 200. The message id and timestamp match the publish response, so this
is that message and not a coincidence. **Vercel Queues delivers to a push consumer on this account**,
which is what tickets 05 through 12 rest on.

**What the deployment turned out to need, none of it visible from the repository.** Five things had
to be fixed in the platform before the pipeline could run, and each is now recorded in
`CLOUD_SETUP.md`: the three Vercel repository secrets were never created; the access token had to
reach a team-owned project; the Vercel project had no framework preset, because it was imported
while the repository still held only documentation, so App Router routes were invisible and the
queue trigger matched nothing; every environment variable was Vercel's write-only `sensitive` type,
which `vercel pull` cannot read back, breaking both the production migration and C-4's value check;
and `BLOB_READ_WRITE_TOKEN` was empty while both seed passwords were six characters, which US-1.3
would have refused.

**Also worth knowing:** while checking how Prisma behaves with an empty migration
history, a `prisma migrate deploy` fell through to the production connection string
in `.env` and created an empty `_prisma_migrations` table there. It applied no
migration and changed no data - the schema had no models - and the first pipeline run
will record `0000_baseline` in it as normal. It is why `prisma.config.ts` now loads no
`.env` file at all.

**Decisions**
- The spec's Design section calls for "the product name" but never gives one; took
  `README.md`'s title rather than coining a second name - `app/page.tsx:4`.
- shadcn 4 replaced base colours with presets; picked `vega`, the one whose base
  colour is neutral and whose font is Inter, as the spec's Design section names both.
  Rejected the CLI default `nova`, which is Geist - `components.json:3`.
- Prisma 7 moved connection URLs out of the schema, so the pooled/unpooled split is
  now two places: `prisma.config.ts` for Migrate, the client's adapter for the
  application. Chose `@prisma/adapter-pg` over `@prisma/adapter-neon` because the
  runtime is Node, not edge, so the WebSocket driver buys nothing -
  `lib/db/prismaClient.ts:13`.
- The schema has no models yet, so the baseline migration is empty. Added it anyway:
  without any migration both `migrate deploy` steps exit zero having done nothing, and
  the pipeline's migrate leg would first be exercised by ticket 02, after production
  had already been deployed - `prisma/migrations/0000_baseline/migration.sql:1`.
- Nothing loads a `.env` file for the CLI or the test run. Rejected the
  `import 'dotenv/config'` that Prisma scaffolds: the file `vercel env pull` writes
  points at production, so that line silently migrates production whenever a command
  is run without an explicit environment - `prisma.config.ts:1`.
- C-4's grep is stricter inside the pipeline than outside it: locally a plain
  `next build` satisfies it, in CI every browser-facing root must have contributed
  files and every operator-set credential must have a value to check against.
  Rejected demanding the deployment output everywhere, which would make the suite
  unrunnable without Vercel credentials - `tests/integration/clientSecrets.test.ts:56`.
- The Vercel project carried no framework preset, so `vercel build` looked for functions in a
  top-level `api/` directory and the queue trigger's pattern matched nothing. Pinned
  `"framework": "nextjs"` in `vercel.json` rather than setting it in the dashboard, so a project
  recreated from scratch gets it right - `vercel.json:3`.
- TypeScript is held at 6.x and ESLint at 9.x, both because the lint toolchain breaks
  on their next majors; the reason is recorded where a reader meets it -
  `eslint.config.mjs:5`.

**Unresolved**
- The CI database is a copy-on-write clone of production rather than an empty one.
  Both reviews raised it; the suggested fix does not work - a schema-only Neon branch
  copies `_prisma_migrations` without its rows, so `migrate deploy` would re-run every
  `CREATE TABLE` against tables that already exist (measured, not assumed). The other
  option is `prisma migrate reset`, which Prisma itself refuses to let an agent run
  unattended and which would sit in the pipeline one misconfigured variable away from
  production. Documented in `CLOUD_SETUP.md` instead, including why not schema-only.
- `app/api/smoke/publish/route.ts` is unauthenticated and unrate-limited, so one
  request buys one billable consumer invocation and one log line. The ticket specifies
  it open, there is no session mechanism to hook into until ticket 03, and a shared
  secret would add a variable outside the documented inventory. It carries a comment
  saying it is deliberate and temporary.
- The consumer does not parse its payload. Only the project's own OIDC credential can
  publish to the topic, so there is no reachable input to validate, and the route is
  deleted with the topic.
- Which connection string is pooled is configuration, not code: the code is pinned to
  read `DATABASE_URL`, and the workflow is pinned to put the pooled branch string
  there. Nothing asserts the string itself contains `-pooler`, because that would be
  asserting the environment rather than the application.
