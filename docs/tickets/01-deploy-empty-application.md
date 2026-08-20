---
id: 01
status: todo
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
