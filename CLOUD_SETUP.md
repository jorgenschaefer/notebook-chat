# Cloud setup

Everything this project needs from a cloud provider, in the order it has to be done, with the
value each step produces and where that value is entered. Nothing here is optional: the pipeline
deploys and migrates from the first commit onwards, so all of it has to be in place before there
is any feature code to run.

Read `ARCHITECTURE.md` for why the architecture wants these services. This document is only
concerned with getting the accounts, the keys, and the wiring in place.

## What you are setting up

| Provider | Gives you | Free tier enough? |
| --- | --- | --- |
| GitHub | The repository, and CI running the test suite | Yes |
| Neon | Postgres. CI stands up its own, so this is production only | Yes |
| Google AI Studio | The Gemini API key: generation and File Search | Works, but see the Tier 1 note |
| Vercel | Hosting, Blob storage, Queues | Hobby works for everything here |

There is no email provider, no Redis, and no separate queue service — password reset is out of
scope, rate limits are Postgres counter rows, and Queues is part of Vercel.


## Order, and why it matters

1. **GitHub first** — Vercel deploys from the repository, so it has to exist before the project.
2. **Neon and Google AI Studio next** — they produce values the Vercel project needs at creation.
3. **Vercel after those** — the project, then Blob, then the Queues trigger.
4. **GitHub Actions last** — it needs the Vercel token from step 4 and the production
   migration string from step 2, and it is what performs the first deployment.

The one thing you cannot reorder: **the Blob store's access mode is fixed at creation and cannot
be changed afterwards.** Create it private. A public store would put every uploaded PDF outside
the tenancy boundary C-1 claims, and the only fix is a new store.

---

## 1. GitHub

1. Create the repository and push this code to `main`.
2. Nothing else yet. Actions secrets come in step 5, once there is a project to deploy to.

Keep the repository private until you are ready to submit. The seeded account passwords are
never committed (see step 6), but the deployed URL is public from the first deploy.

## 2. Neon — Postgres

1. Sign up at [neon.tech](https://neon.tech) and create a project. Pick the region closest to
   the Vercel region you will deploy to; a cross-continent hop shows up on every query.
2. From the project dashboard, copy the **pooled** connection string. It is the one whose host
   contains `-pooler`. This becomes `DATABASE_URL`.

   Use the pooled string, not the direct one. Serverless functions open a connection per
   invocation and exhaust a direct Postgres connection limit under load — with no visible
   failure until it fails all at once. This is the single most common way a Vercel-plus-Postgres
   deployment falls over.
3. Copy the **unpooled** string too — the same host without `-pooler`. This becomes
   `DIRECT_DATABASE_URL`, which Prisma Migrate needs because it cannot run over a transaction
   pooler.

No API key, and no project id: CI stands its test database up on the runner rather than branching
this project, so nothing outside your Vercel project ever reaches Neon.

## 3. Google AI Studio — the Gemini API key

1. Go to [aistudio.google.com](https://aistudio.google.com) and sign in with a Google account.
2. **Get API key → Create API key**, attached to a Google Cloud project. This is `GEMINI_API_KEY`.
3. **Link a billing account to that project to move it to Tier 1.** Two reasons, and the second
   matters more than the first:
   - File Search storage rises from 1 GB to 10 GB. Twenty 20 MB PDFs in one notebook is 400 MB,
     so the free 1 GB is roughly two full notebooks across all users.
   - On the free tier, Google may use API data to improve its products. On a paid tier it does
     not. You are uploading documents on a reviewer's behalf.
4. Decide the chat model and set it as `GEMINI_CHAT_MODEL` — `gemini-3.6-flash` at the time of
   writing. It is configurable rather than hard-coded because model ids go stale: `gemini-2.5-flash`
   already returns `404` for new API projects.

There is nothing to create on the File Search side. Stores are created by the application, one
per notebook, and the API key is the only credential involved.

## 4. Vercel — hosting, Blob, Queues

### 4a. The project

1. Sign up at [vercel.com](https://vercel.com) and **Add New → Project**, importing the GitHub
   repository.

   The project is created before the application exists, so Vercel detects no framework and
   leaves the preset empty. An empty preset makes it look for functions in a top-level `api/`
   directory and ignore App Router route handlers entirely, which breaks the queue consumer's
   trigger. `vercel.json` pins `"framework": "nextjs"`, so the setting lives in the repository
   rather than depending on detection.
2. **Deploys from Git are disabled in `vercel.json`**, not in the dashboard — there is
   no setting for it under **Settings → Git**, which covers only the Git connection, LFS and
   deploy hooks:

   ```json
   { "git": { "deploymentEnabled": false } }
   ```

   Until that lands, a push may start a build that fails for want of an application. That is
   noise, not a problem. The `false` is deliberately not `{ "main": false }`: a per-branch map
   leaves every other branch deploying on push, so a feature branch still builds without waiting
   for a check — and it builds in Preview, which holds none of the credentials below, so it fails
   on the first module that wants one. The explicit `vercel deploy --prebuilt --prod` CI runs is
   unaffected either way; the property governs deploys triggered by commits.
3. Add the environment variables under **Settings → Environment Variables**, for Production only —
   nothing builds in Preview now, and local development reads `.env` rather than the platform:

   - `DATABASE_URL` — the pooled string from step 2
   - `DIRECT_DATABASE_URL` — the **unpooled** string, same dashboard, host without `-pooler`. Prisma Migrate cannot run over a transaction pooler; the application never uses this one
   - `GEMINI_API_KEY` — from step 3
   - `GEMINI_CHAT_MODEL` — e.g. `gemini-3.6-flash`
   - `SEED_USER_A_EMAIL`, `SEED_USER_A_PASSWORD`
   - `SEED_USER_B_EMAIL`, `SEED_USER_B_PASSWORD`

   The seed passwords must be at least 12 characters; the seed script refuses anything shorter
   and creates nothing. Generate them rather than inventing them: `openssl rand -base64 18`.

   **Never prefix any of these with `NEXT_PUBLIC_`.** That prefix inlines the value into the
   client bundle, and a test in the suite greps the built bundle to make sure none of them is
   there (C-4).

   There is deliberately no `SESSION_SECRET`. The session token is 256 bits of random stored as a
   SHA-256 hash, so nothing is signed and there is no key to manage.

   Add them from `.env`. Each command prompts for the value, so nothing reaches a command line or
   your shell history. `--force` overwrites in place, so production is never briefly missing one:

   ```bash
   # credentials — write-only
   for V in DATABASE_URL DIRECT_DATABASE_URL GEMINI_API_KEY BLOB_READ_WRITE_TOKEN \
            SEED_USER_A_EMAIL SEED_USER_A_PASSWORD SEED_USER_B_EMAIL SEED_USER_B_PASSWORD; do
     vercel env add "$V" production --sensitive --force
   done

   # configuration — readable, so "which model is deployed?" stays answerable
   vercel env add GEMINI_CHAT_MODEL production --no-sensitive --force

   # the pipeline's own copy, because it cannot read the one above
   gh secret set DIRECT_DATABASE_URL
   ```

   For the two database URLs take the **commented production** line from `.env`, not the live
   development one. Check the lengths before and after: an empty paste leaves a key with no value,
   and a seed password under the twelve characters US-1.3 requires means the seed creates nothing —
   both bite much later than they are made.

   **Credentials go in as `sensitive`, which is write-only.** The value is injected at build and
   at runtime, and nothing reads it back out — not the dashboard, not `vercel env ls`, not
   `vercel pull`, not a leaked project token. `vercel env add` defaults to sensitive for
   production, so this is also what you get if you add one by hand without thinking about it.

   Two consequences follow, and both are deliberate. The pipeline cannot read production values,
   so it keeps its own copy of the one credential it needs — `DIRECT_DATABASE_URL`, as a GitHub
   secret. And `vercel env pull` does not bootstrap a local environment, so `.env` is maintained
   by hand; see **Local development** below.

### 4b. Blob storage

1. **Storage → Create Database → Blob.**
2. **Choose private access.** This is irreversible — see the warning above. Private means read
   access requires authentication and blobs are delivered through your own Functions via `get()`,
   which is exactly the model the design needs: the queue consumer is the only reader, and no
   PDF is ever served back to the browser.
3. Pick the same region as the Vercel project.
4. Open the store's **Projects** tab → **Connect to Project**, and connect it to all three
   environments. This adds `BLOB_STORE_ID`, `VERCEL_OIDC_TOKEN` and `BLOB_WEBHOOK_PUBLIC_KEY`
   automatically. Do not set those by hand.
5. Copy `BLOB_READ_WRITE_TOKEN` from the store into the project's environment variables if it is
   not already there.

   Connected projects authenticate through OIDC by default, so most Blob calls need no token at
   all. The long-lived read-write token is still required for one thing this application does:
   minting the scoped client-upload token in `handleUpload`, which is how a 20 MB PDF gets from
   the browser to Blob without passing through a function (C-8, and the 4.5 MB request body cap
   that makes a proxied upload impossible).

### 4c. Queues

There is nothing to provision and no key to copy. Queues authenticates through OIDC, topics are
created implicitly on first publish, and the consumer is declared in `vercel.json`:

```json
{
  "functions": {
    "app/api/queues/ingestion/route.ts": {
      "experimentalTriggers": [
        { "type": "queue/v2beta", "topic": "ingestion", "retryAfterSeconds": 60 }
      ]
    }
  }
}
```

Three consequences worth knowing before you rely on it:

- **The consumer has no public URL.** Only Vercel's queue infrastructure can invoke it, so it
  needs no authentication of its own and never appears in the public route table.
- **There is no dead-letter queue and no built-in attempt limit.** Vercel retries until the
  message expires (retention defaults to 24 hours). The five-attempt cap lives in the consumer
  itself: a failure is thrown back to ask for redelivery, and on the fifth delivery it is
  swallowed instead, which acknowledges the message — and that is where the source is marked
  `FAILED`.
- **Push topics are partitioned by deployment id**, so a message published by one deployment is
  delivered back to that same deployment. Redeploying mid-ingestion drains the old one rather
  than handing work to code that may expect a different message shape.

Confirm a publish-and-receive round-trip on the deployed application before building anything on
top of it. US-0.2 makes this an acceptance criterion precisely because everything about sources
depends on it and there is no synchronous fallback.

## 5. GitHub Actions

Add these repository secrets under **Settings → Secrets and variables → Actions**:

- `VERCEL_TOKEN` — **Account settings → Tokens** on Vercel. The scope must reach the project,
  which is owned by a *team*, so select that team in the Scope dropdown and then the project
  inside it. Copy the value straight into the secret rather than through an editor; a truncated
  paste fails as `Could not retrieve Project Settings`, which reads like a permissions problem
- `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` — both appear in `.vercel/project.json` after `vercel link`
- `DIRECT_DATABASE_URL` — the pipeline migrates production with it, and cannot read Vercel's copy
  because that one is stored write-only. Take the commented production line from `.env`

CI runs the suite against a `postgres:18` service container standing beside the runner, migrated
by the job before the tests start. The order is fixed: **build, then test, then deploy, then
migrate production.** The build comes first because C-4's test greps the production bundle, so the
artefact has to exist before the suite runs; the deploy ships that same output only if the suite
is green, which is the whole reason automatic deploys are off.

**Beside the runner, because distance is the whole cost.** The suite is a chain of database round
trips, and GitHub's runners are in US East while a Neon project is wherever you created it. Against
a database in `eu-central-1` each round trip cost roughly a seventh of a second, which stretched
twenty-five seconds of tests to over fifteen minutes and timed whole files out at Vitest's
five-second default. On the loopback address the same 294 tests finish in about twenty-five
seconds. The container's password is in the workflow in plain sight: nothing outside the runner
can reach it, and it is destroyed when the job ends.

It starts empty, which the suite is written for — no file reads a row it did not write, and the
one test that needs seeded accounts runs the seed script itself with credentials of its own. Two
things that costs, both accepted knowingly and recorded in `ARCHITECTURE.md`'s **Residual risks**:
a migration that only fails against existing rows is not caught until the pipeline's last step,
and nothing exercises the pooled connection production actually uses.

Gemini and Blob are stubbed at their client boundary in tests, so CI needs neither key.

## 6. Seed the accounts

Once the first deploy is live:

```bash
node --env-file=.env.production.seed --import tsx prisma/seed.ts   # creates the two accounts
```

where `.env.production.seed` is a throwaway file you write by hand from `.env`'s **commented
production** lines plus the four `SEED_USER_*` values, and delete afterwards. Run it from a shell
that has none of those variables set: `--env-file` fills in what the environment is missing and
never overrides what it already has, so a `DATABASE_URL` left over from another command wins over
the file and seeds the wrong database. It is four lines and one command, and it is deliberately
not automated.

**`vercel env pull` cannot supply these.** Production credentials are stored write-only,
so the pull writes the literal `[SENSITIVE]` in place of every value — seeding from it would fail
on a connection string that is not one. `.env` is the only readable copy of these values that
exists anywhere, which is also why it belongs in a password manager.

Nothing in this project loads a `.env` file on your behalf — not the Prisma CLI, not the test
run — so every command that reaches a database is handed one explicitly. That is deliberate: `.env`
points at the **development** branch, and a tool that picks it up silently is a tool that seeds the
wrong database on a day you meant something else.

This creates exactly two accounts from the `SEED_USER_*` variables. It is a deliberate manual
step, not a build command — re-running it is how a forgotten password is reset, and it deletes
the existing sessions of any account whose password changed.

There is no sign-up route, by design. The deployed URL is public, and a registration form there
would be an open door in front of a paid model API.

Then check it where it counts: open the deployed URL, sign in as each of the two accounts, and
sign out again. Type each email exactly as you set it, capitalisation included: an address is
matched as stored, and a mistyped one is refused in the same words a wrong password is. Nothing in CI can do this for you — CI seeds a database on the runner and never
touches production — so a seed run that reported success against a database the deployment does
not read would look exactly like a seed run that worked.

**The credentials are not committed to this repository.** They are supplied separately,
alongside the repository link and the deployed URL.

## Local development

```bash
vercel link          # associates the directory with the Vercel project
vercel env pull      # writes .env.local with every variable, including OIDC tokens
```

`.env` and `.env.local` are both gitignored. `vercel env pull` is what makes the Blob and Queues
SDKs work locally — without the OIDC tokens they cannot authenticate off-platform.

**It does not bring credentials down with them.** They are stored write-only, so the pull writes
the OIDC tokens and the literal `[SENSITIVE]` in place of every credential. `.env` is maintained by
hand and is the only readable copy of these values that exists — so it is the file to edit when a
credential changes, followed by re-adding it to Vercel and, for `DIRECT_DATABASE_URL`, to GitHub.

**Delete the credential lines the pull writes into `.env.local`.** Next.js loads `.env.local` ahead
of `.env`, so a `DATABASE_URL=[SENSITIVE]` there shadows the real one and the app fails on a
connection string that is not one. Keep the OIDC tokens, drop the rest.

**Point the local database at a development branch.** `next dev` must not write to the database a
reviewer is looking at, and a stray `prisma migrate` must not reshape it. Create a branch in the
Neon console (or with the API) and put its pooled string in `DATABASE_URL`
and its unpooled string in `DIRECT_DATABASE_URL`. Keeping the production pair commented out in
`.env` makes them easy to find and impossible to load by accident. After any `vercel env pull`,
either delete the two database lines from `.env.local` or override them there with the branch.

Run the app with `vercel dev` if you want queue delivery to work locally; `next dev` is fine for
everything else.

### Running the suite

```bash
DATABASE_URL='postgresql://unused' npm run test:unit    # needs the variable, not a database
```

The full gate, `npm run check`, is typecheck, lint and both test layers, and the integration layer
needs two things the unit layer does not: a production build on disk for the client-bundle checks,
and a `DATABASE_URL` of its own.

```bash
vercel build --prod    # or `next build`, which covers all but the
                       # deployment-output check CI insists on

docker run -d --name notebook-chat-test -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=notebook_chat_test -p 5432:5432 postgres:18
export DATABASE_URL='postgresql://postgres:postgres@localhost:5432/notebook_chat_test'
export DIRECT_DATABASE_URL="$DATABASE_URL"
npm run migrate && npm run check
```

A container is what CI uses, and the fastest thing to hand: the suite is a chain of round trips,
so it finishes in about twenty-five seconds against loopback and took two and a half minutes
against a Neon branch in the next country. A Neon branch of your own still works if you would
rather not run Docker — `npx neonctl branches create --name dev-$USER`, then its pooled and
unpooled strings — but never the production string sitting in `.env.local`.

Either way, migrate it first. The suite migrates nothing, but it asserts that every migration in
the repository has been applied to the database it was handed — which is true of a database you
migrated and false of production until the pipeline's last step has run.

## Complete variable reference

| Variable | Set by | Where |
| --- | --- | --- |
| `DATABASE_URL` | You, from Neon (pooled) | Vercel env |
| `DIRECT_DATABASE_URL` | You, from Neon (unpooled) | Vercel env, and a GitHub Actions secret: the pipeline migrates production with it and cannot read Vercel's write-only copy |
| `GEMINI_API_KEY` | You, from AI Studio | Vercel env |
| `GEMINI_CHAT_MODEL` | You | Vercel env |
| `BLOB_READ_WRITE_TOKEN` | Created with the Blob store | Vercel env |
| `BLOB_STORE_ID` | Vercel, on connecting the store | Automatic |
| `VERCEL_OIDC_TOKEN` | Vercel, rotated per deployment | Automatic |
| `BLOB_WEBHOOK_PUBLIC_KEY` | Vercel, on connecting the store | Automatic |
| `SEED_USER_A_EMAIL` / `_PASSWORD` | You (12+ chars) | Vercel env |
| `SEED_USER_B_EMAIL` / `_PASSWORD` | You (12+ chars) | Vercel env |
| `VERCEL_TOKEN` | You, from Vercel account settings | GitHub Actions secret |
| `VERCEL_ORG_ID` / `VERCEL_PROJECT_ID` | `.vercel/project.json` after `vercel link` | GitHub Actions secret |
| Queues credentials | — | None. OIDC, automatic |

## Before you call it set up

- [ ] Every credential's value is a sensible length, and the two database URLs came from `.env`'s commented production lines
- [ ] Every credential reads `sensitive` in Vercel; `GEMINI_CHAT_MODEL` does not, because it is configuration
- [ ] `DIRECT_DATABASE_URL` is a GitHub Actions secret as well as a Vercel one — the pipeline cannot read Vercel's write-only copy
- [ ] `vercel.json` carries `git.deploymentEnabled = false`; the Actions workflow is what deploys
- [ ] A push to `main` deploys only after a green suite, and a failing test blocks it
- [ ] The deployed URL loads
- [ ] Both seeded accounts can sign in
- [ ] A message published on the deployed app reaches the consumer (see 4c)
- [ ] The Blob store reads **private** in the dashboard
- [ ] Fetching a stored blob's URL unauthenticated is refused (C-14)
- [ ] The Gemini project shows a linked billing account, i.e. Tier 1
- [ ] `git grep NEXT_PUBLIC_` finds nothing holding a secret

## Things that cannot be undone

- **The Blob store's access mode.** Private or public is decided at creation. Get this wrong and
  you create a new store and move the objects.
- **The Blob store's region**, and a Neon project's region. Both are fixed at creation.
- **A Neon API key** is displayed once. Losing it means issuing a new one.
- **A Gemini API key** is displayed once, with the same consequence.

## Rough costs

Everything here fits in free tiers except the Gemini billing link, which is what moves the
project to Tier 1. That link does not itself cost anything — you pay for tokens and File Search
storage as used, and for a two-account demo that is cents rather than euros. Vercel Hobby covers
the hosting, Blob storage and Queues operations at this volume; Neon's free tier covers the
database and its CI branches.

The absent ceiling worth knowing about: there is no global spend cap on the Gemini API in this
design. With two seeded accounts and per-account rate limits that is a capacity question rather
than an abuse one, but it would be the first thing to fix before opening sign-up.
