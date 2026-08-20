---
id: 01
status: todo
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: b665244b43e4
---

# Deploy an empty application from main with its tests gating the deploy

## Satisfies
- **US-0.1** - CI runs the suite against an ephemeral Neon branch database, and a failure blocks the deploy
- **US-0.2** - a stable public URL, every variable server-side, and a queue message observed reaching the consumer
- **C-4** - no secret value appears in the client bundle

## Preconditions
- The cloud accounts described in `CLOUD_SETUP.md` already exist and are wired: the GitHub repository, the Neon project and its API key, the Gemini key, the Vercel project, a **private** Blob store connected to it. None of this can be created from code. If any is missing, halt `blocked` rather than working around it.

## Touches
- Nothing. The repository holds only documentation.

## Provides
- A Next.js App Router application in TypeScript, with Tailwind and shadcn/ui initialised on the neutral palette the spec's Design section names.
- **A public landing route at `/`** - the only route C-3 exempts besides sign-in. Ticket 03's route-table test needs it to exist and to be named.
- Prisma pointed at Neon through the pooled connection string, with a migration workflow later tickets extend.
- A Vitest setup with two layers later tickets write into: unit tests beside their subject, and an integration layer that runs against a real Neon branch database.
- **A GitHub Actions workflow that both tests and deploys, in that order**: create a Neon branch, run the suite against it, drop the branch, and *only on a green suite* run `vercel build --prod` and `vercel deploy --prebuilt --prod`. Vercel's automatic production deploys are turned off in the project settings, which is what makes a failing test block the deploy rather than race it. That setting is a dashboard action, not code - if it is still on, US-0.1 is false however the workflow is written.
- A proven queue publish-and-consume path on a **`smoke` topic**, kept deliberately separate from the `ingest-source` topic ticket 05 owns: `@vercel/queue`, a publisher at `app/api/smoke/publish/route.ts`, and a consumer at `app/api/queues/smoke/route.ts` declared through a `queue/v2beta` trigger in `vercel.json`.
  **All of it is temporary.** Ticket 05 deletes both routes and the trigger entry. Ticket 03's route-table test exempts the publisher by name until then, because it is unauthenticated and would otherwise fail that test the moment it is written.
- A test that greps the production client bundle for every secret env var name and asserts no match, which keeps holding as later tickets add code.

## Out of scope
- Every feature. No auth, no schema beyond what Prisma needs to connect and migrate, no UI past whatever the smoke route needs.
- The ingestion consumer, the ingestion topic's message shape, and any `Source` model. Ticket 05 owns all of it; building it here would be guessing at a shape that ticket defines.
- `ARCHITECTURE.md` - ticket 13.
- Any `maxDuration` setting. The chat route does not exist yet; ticket 08 sets it.

## Verification
- US-0.2's round trip must be observed **against the deployed application**, not against `vercel dev`. The consumer has no public URL, so the evidence is its invocation in the Vercel runtime logs; quote that line into this ticket's `Record`, and ticket 13 lists it among the manual checks. Whether Vercel Queues delivers to a push consumer on this account is the one unknown the whole ticket order exists to surface, and a local run does not answer it. If it cannot be made to work, halt `blocked`: there is deliberately no synchronous fallback, and tickets 05 through 12 all rest on it.
- C-4's grep runs over the production build output, not the dev server.
