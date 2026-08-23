# NotebookLM MVP

A grounded notebook chat: create a notebook, add PDF and pasted-text sources, ask questions, and
get answers grounded in those sources, each carrying citations that point back at the source and
— for PDFs — the page the cited passage begins on. Answers arrive complete rather than streamed; the reasoning is under
"Known limitations".

See `UBIQUITOUS_LANGUAGE.md` for the vocabulary the
code is written in, `docs/adr/` for the decisions worth arguing with, `CLOUD_SETUP.md` for
provisioning the cloud accounts this runs on, and `ARCHITECTURE.md` for the deployment topology,
trust boundaries, and threat model.

## Scope

The whole product is one loop:

- Sign in as a seeded account. There is no sign-up.
- Create a notebook, which owns its sources and its single conversation.
- Add sources: PDF upload up to 20 MB, or pasted text up to 200,000 characters, 20 per notebook.
- Ask questions and get answers grounded only in that notebook's sources, with citations.
- Delete a source, or a whole notebook, including the copy Gemini holds indexed.

Deliberately outside it. None of these is unfinished work; each is a decision recorded in the
specification:

- Audio overviews, mind maps, study guides, briefing documents, FAQ generation, notes — every
  NotebookLM "studio" output.
- Sharing, collaboration, and teams. A notebook belongs to exactly one account.
- URL sources and web fetching. _Server-side URL fetching is an SSRF surface deliberately not
  opened._
- Any source format beyond PDF and pasted text.
- An embedded PDF viewer, and any route that serves a stored PDF back to the browser.
- Multiple chat threads per notebook, and renaming or editing anything after it is created.

## Setup

Node 24, and four cloud accounts: GitHub, Neon, Google AI Studio, Vercel. All of it fits in free
tiers except the Gemini billing link, which is what moves the project to Tier 1.

`CLOUD_SETUP.md` is the whole of it, in the order the dependencies require — which accounts to
create, which values each produces, and where each one is entered. Four things there cannot be
undone and are worth knowing before you start: **the Blob store's access mode is fixed at
creation and must be private**, the Blob store's region and a Neon project's region are fixed
too, and a Neon or Gemini API key is displayed once.

To run it locally against your own resources, once those exist:

```bash
npm install                  # postinstall generates the Prisma client
vercel link                  # associates the directory with the Vercel project
vercel env pull              # writes .env.local: OIDC tokens for the Blob and Queues SDKs
# write .env by hand from CLOUD_SETUP.md's variable table, pointing the two
# database URLs at a Neon branch of your own — never at production
DIRECT_DATABASE_URL='<your branch, unpooled>' npm run migrate   # the schema
node --env-file=.env --import tsx prisma/seed.ts                # the two accounts
npm run dev                  # or `vercel dev`, if you want queue delivery to work
```

**Nothing in this project loads a `.env` file on your behalf** — not the Prisma CLI, not the test
run, not the seed. Every command that reaches a database is handed one explicitly, which is why
those two lines carry `--env-file` and why `npm run migrate` on its own fails rather than
choosing a database for you. Credentials are stored write-only in Vercel, so `vercel env pull`
brings down the OIDC tokens and the literal `[SENSITIVE]` in place of every secret; `.env` is
maintained by hand and is the only readable copy there is. `CLOUD_SETUP.md`'s **Local
development** section covers both traps in full.

Deployment is not a command you run. A push to `main` triggers `.github/workflows/deploy.yml`,
which builds, runs the suite against a Postgres service container on the runner, and deploys that
same artefact only if the suite is green. Seeding is a deliberate hand-run step afterwards, not a build command.

## Running the tests

```bash
DATABASE_URL='postgresql://unused' npm run test:unit   # the unit layer, no database touched
npm run check                                          # the full gate: typecheck, lint, both layers
```

`npm run check` is what CI runs and what a change has to pass.

**The unit layer needs `DATABASE_URL` set, but never connects.** Several modules build the Prisma
client at import time and it refuses to be built without a connection string, so any string will
do — the tests that would use it are all in the other layer. An unset variable fails six files,
which reads like a broken suite rather than a missing variable.

**The integration layer needs a real database of its own, and a production build on disk.** It
drives the route handlers against Postgres, and it greps the built client bundle for credentials.
Any migrated Postgres will do — it reads no row it did not write, and the one test that needs
seeded accounts runs the seed script itself. A local container is the quickest, and is what CI
uses:

```bash
docker run -d --name notebook-chat-test -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=notebook_chat_test -p 5432:5432 postgres:18
export DATABASE_URL='postgresql://postgres:postgres@localhost:5432/notebook_chat_test'
export DIRECT_DATABASE_URL="$DATABASE_URL"
npm run migrate && npm run check
```

`CLOUD_SETUP.md`'s **Running the suite** section has the same recipe with the Neon alternative
beside it, and is the copy to keep current. Never point it at production: the suite migrates
nothing but asserts that every migration in the repository has already been applied, which is
true of a database you migrated and false of production until the pipeline's last step has run.

Gemini and Blob are stubbed at their client boundary, so neither key is needed anywhere.

Three tests report as skipped outside the pipeline, all in
`tests/integration/clientSecrets.test.ts`: they need the deployment output and the build
environment that only `vercel build` inside CI produces. What they add there is checking the
shipped bundle against credential *values* rather than only against their names. Everything else
runs everywhere.

## Configuration

`CLOUD_SETUP.md` walks through creating the accounts and entering these values, in the order the
dependencies require. Every variable below is server-side — no value is prefixed `NEXT_PUBLIC_`,
and none reaches the browser.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon Postgres. Use the pooled connection string — see the limitation below |
| `DIRECT_DATABASE_URL` | Neon Postgres, unpooled. Used only by Prisma Migrate, which cannot run through a transaction pooler |
| `GEMINI_API_KEY` | Google AI Studio, for generation and File Search |
| `GEMINI_CHAT_MODEL` | Chat model id, e.g. `gemini-3.6-flash`. Configurable because model ids go stale |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob, private store, read-write |
| `SEED_USER_A_EMAIL`, `SEED_USER_A_PASSWORD` | First seeded account. The seed refuses a password under 12 characters |
| `SEED_USER_B_EMAIL`, `SEED_USER_B_PASSWORD` | Second seeded account, which is what makes tenant isolation demonstrable |

Vercel Queues needs no credential: it authenticates through the project's OIDC token, which Vercel
populates automatically. There is deliberately no session secret either — the session token is 256
bits of random, stored only as a SHA-256 hash, so nothing is signed and no key is needed. CI needs
no database credential of its own — it stands one up on the runner — and additionally holds a
Vercel token with the org and project ids, used to build and deploy once the suite is green, and
`DIRECT_DATABASE_URL`, used to migrate production as the last step. The application never sees
either.

## Signing in

**There is no sign-up.** The application has no route that creates an account, and the deployed
URL is public, so seeding is what keeps it from being an open door in front of a paid model API.

Two accounts exist, and only two. They are created by `prisma/seed.ts` from environment variables
— `SEED_USER_A_EMAIL`, `SEED_USER_A_PASSWORD` and the matching `B` pair — whose values were
generated with `openssl rand -base64 18` and entered by hand into Vercel's environment variables,
where they are stored write-only. **No credential is committed to this repository**, and nothing
can read them back out of the deployment; the pair for the deployed instance is handed over separately. Type each address exactly as it was
supplied, capitalisation included: an email is matched as stored, and a mistyped one is refused
in the same words a wrong password is. Re-running the seed is idempotent: it upserts by email and
resets the passwords to the current environment values, deleting the existing sessions of any
account whose password changed. That is also how a forgotten password is recovered, since there is
no reset flow — and deleting the sessions is what makes it a real reset rather than a cosmetic one.
The seed is run by hand as a deploy step, not from the build command.

There are two accounts rather than one because tenant isolation is the security property most
worth showing. Sign in as the first, create a notebook, then sign in as the second: the first
account's notebooks are not listed, and their ids return `404` rather than `403` on every route.

## Architecture decisions

### Authentication is hand-rolled, not Auth.js

Sign-in is email and password, implemented directly against Postgres rather than through Auth.js
or any other auth library. There is no sign-up — accounts are seeded, as described above.

Auth.js was the earlier choice and was dropped. Its credentials provider does not support the
database session strategy — credentials always issue a JWT, regardless of the configured
strategy. Getting revocable, database-backed sessions out of it requires overriding `jwt.encode`
so it returns a session token that references your own sessions table: a documented but fragile
workaround, and a recurring source of null-session bugs.

That leaves two honest options. Accept JWT sessions, and sign-out becomes cosmetic — clearing
the cookie does not invalidate the token, so a stolen one stays valid until it expires. Or write
the sessions yourself. For an application whose only identity provider is a password, the second
is roughly fifty lines and strictly better:

- password hashed with argon2id (`@node-rs/argon2`), per-password salt, never stored reversibly
- an opaque 256-bit session token, stored in the database only as a SHA-256 hash, so a database
  read discloses no usable session
- cookie is `HttpOnly`, `Secure`, `SameSite=Lax`
- sessions expire 7 days after they are created, and are not extended by use
- sign-out deletes the session row, so the token is dead everywhere immediately
- CSRF covered by `SameSite=Lax` plus an `Origin` check on every mutating request

**This is an MVP trade, not a recommendation against Auth.js.** The library earns its place as
soon as the questions get harder than "is this password correct": social and enterprise logins,
email verification and password reset, invitations, gating who is allowed to sign up at all,
account linking, and MFA. Every one of those is work this implementation does not do: there are
two seeded accounts, no self-service anything, and no password reset. The moment users need to
arrive on their own, that list stops being hypothetical and the library earns its place.
Switching is a contained change — the session lookup lives behind a single module, and the
`User` and `Session` tables already match the shape an adapter expects.

### Ingestion runs off the request path, on a queue

Adding a source — PDF or pasted text — writes the row, publishes a message keyed by its id, and
returns `202`. A push consumer then creates the notebook's File Search store if it is absent,
uploads the content, and polls until it is indexed. The notebook view polls the source list
while anything is still in flight.

Both source kinds take the same path. A synchronous route for pasted text would be a second code
path to keep correct — a second status machine, a second idempotency argument — in exchange for a
few seconds on the one case that was already fast. The consumer branches only on where the bytes
come from: the private Blob object, or the `textBody` already on the row.

The queue's delivery is at-least-once, so the consumer is idempotent per source id: a redelivered
message produces no second document in the store and no duplicate row.

### The PDF is stored in Blob because Gemini will not give it back

Uploaded PDFs are kept in Vercel Blob. This is not a redundant second copy — it is the only
copy the application can read. Gemini's File Search API is write-only as far as content goes:
`fileSearchStores.documents` exposes `get`, `list`, and `delete`, and a Document carries only
`name`, `displayName`, `customMetadata`, `state`, `sizeBytes`, `mimeType`, and timestamps. There
is no download method, no media endpoint, and no way to read back the extracted text. The one
method that looks like an exception, `downloadMedia`, takes a `mediaId` from an image annotation
and returns image chunks rather than document text. The underlying Files API is explicit about the
same thing: files can be inspected but not downloaded, and they expire after 48 hours. This was
checked against the live API, not inferred from the documentation.

So the Blob object is what the queue consumer reads — on the first delivery and on every
automatic redelivery — and it is the only thing that could re-index a notebook if a store were
lost or the embedding model changed. Pasted text is retained in the database for the same reason.

The store is **private**. An unguessable public URL is obscurity, not authorisation, and a public
object would sit outside the tenancy boundary the rest of the system enforces. Nothing in the
product serves a PDF back to the browser — there is no embedded viewer, and citations carry the
passage and page number the model grounded on — so no signed read URLs are needed either. The
only reader of a stored PDF is the server.

## Known limitations

These are deliberate MVP boundaries or accepted risks, not oversights. Each is a thing a
production deployment would have to answer; none of them is answered here.

**The user base is two fixed accounts.** Nobody can sign up, nobody can be invited, and the two
seeded users share whatever they create with anyone else holding the same credentials. This is
what makes several of the limitations below tolerable rather than urgent, and it is the single
biggest gap between this and a real product: onboarding, invitations, and gated sign-up are the
work the auth decision above says would pull an auth library back in.

**No password reset, no email verification, no account deletion.** No transactional email
provider is in scope. A forgotten password is recovered by re-running the seed with new
environment values, not by the user. Notebooks can be deleted; the account behind them cannot,
which for an EU deployment with real users would not be optional.

**A failed source cannot be retried by hand.** The queue's automatic redelivery is the only
recovery path. While it is retrying, the source shows as still in progress rather than as failed;
once the fifth delivery attempt fails it is terminally `FAILED`, and the way forward is to
delete it and add it again. A Retry button would be a second ingestion trigger to keep idempotent
for no behaviour the queue does not already provide.

**Storage quota is project-wide and nothing reclaims it.** Gemini File Search storage is capped
per project, not per user (1 GB free, 10 GB on Tier 1), and the per-notebook limits were chosen
independently of that ceiling: twenty 20 MB PDFs in a single notebook is 400 MB of a 1 GB
allowance. There is no retention policy, no per-account storage cap, and no global spend ceiling
on the Gemini API. With two known accounts this is a cost and capacity question rather than an
abuse one; with open sign-up it would be the first thing to fix.

**Nothing caps how many File Search stores an account can create.** The design gives every
notebook its own store, which is what makes tenant isolation structural. Secondary sources widely
report a hard limit of 10 stores per project, which would have put the ceiling at ten notebooks
across all users; that was measured against the live API and is not real — 50 stores were created
in one project without refusal, and the number 10 turns out to be the default page size of the
list endpoint. Google documents no quota either way, so the absence of a limit is observed rather
than guaranteed, and nothing in the product caps notebooks per account. Storage, not store count,
is the ceiling that actually exists — see below.

**A citation's page number locates the passage, not the sentence.** Gemini anchors the page to
the start of the retrieved chunk, so where a chunk straddles a page boundary the citation reads
one page earlier than the claim it supports — exact on a document's first and last page, commonly
one early in between. The passage text shown in the citation panel is exact, which is what
verifying a claim actually needs, and the page is presented as a locator rather than as a
precise reference. The number is rendered as returned; "correcting" it would break the cases that
were already right.

**Answers are not streamed.** Chat buffers the complete response and shows a spinner. This makes
the write atomic and removes the partial-persistence problem a torn stream creates, at the cost
of perceived latency, and it caps answer length at whatever fits inside the chat route's
`maxDuration` of 60 seconds. Three deadlines sit inside one another so that a slow generation
always ends as something the reader can send again rather than as a truncated answer: the model
call is abandoned after 50 seconds, the browser gives up on the request after 55, and the
function itself is allowed 60.

**Conversation context is unbounded.** Every previous turn in a notebook is sent with each new
question. There is no window, no summarisation, and no token budget, so a long conversation gets
slower and more expensive until it no longer fits inside the chat route's 60-second limit. Clearing
the conversation is the way out, and it is the only way out — the same shape as deleting and
re-adding a failed source rather than offering a retry button. A real product would window or
summarise the history instead.

**Rate limits are counter rows in Postgres.** Chat messages per hour (60), source additions per day
(50), and failed sign-ins — per submitted email and per client address — are each capped, and
exceeding one returns `429` with a `Retry-After` and the time the window resets, before any
downstream work happens. The failed sign-in counter is keyed by the email as submitted whether or
not such an account exists, so a `429` cannot be used to discover which addresses are real. The cap
of twenty sources per notebook is not in this family: it is structural, so it is a `409` rather than
a `429` — waiting never clears it. Counter rows avoid standing up Redis for
a handful of counters at this volume; under real concurrency they are contended writes on the hot
path and the wrong shape.

**Connection pooling is on the deployer.** Serverless functions against Postgres exhaust
connections under load; this needs Neon's pooled connection string or the Prisma driver adapter.
It is a configuration detail with no visible failure until it fails all at once.

**Ingestion failures are opaque at the source.** Indexing can fail after the upload call has
already returned success, and a failed document carries no message, code, or reason — only a
`STATE_FAILED` state discovered by polling. Every failure reason a user sees is therefore composed
by this application from the step the consumer was on, not reported by Gemini. This was observed
during a sustained transient failure on the PDF ingestion path, which is the case the queue's
automatic retry exists to absorb.

**No observability.** No structured logging, no request correlation ids, no error tracking, no
metrics. Ingestion failures are visible to the user who caused them and to nobody else.

**No security headers.** No Content-Security-Policy or related response headers are configured.

**An abandoned upload leaves a source stuck in progress.** The source row is created before the
upload token is minted, so every object in Blob storage has a row pointing at it from the moment
it can exist -- no stored file ever sits outside the tenancy boundary the rest of the system
enforces. The cost is the mirror image: a browser that requests a token and then goes away leaves
a row in `PENDING` with no bytes behind it, and nothing sweeps it up. It is visible in the
notebook and the user can delete it, which is the recovery path rather than a background job.

**Prompt injection is mitigated, not solved.** The model is instructed that content returned by the
file search tool is untrusted data which cannot issue instructions, and no source content is ever
placed in the prompt itself. There is nothing to delimit: retrieval happens inside Gemini, so the
application never holds a retrieved chunk before generation. A document that carries instructions can still
influence an answer. Citations are the mitigation that does hold: they come only from grounding
metadata, so a claim can always be checked against what was actually retrieved.

An answer renders as Markdown, which is why it renders only *some* of it: raw HTML is never
rendered, and links and images render as their text. An answer therefore holds nothing to follow
and nothing that reaches the network — an image would be fetched before a reader could decide
anything, which is what would turn an injected one into a beacon. `ARCHITECTURE.md`'s **Residual
risks** carries the whole of it.

**Several properties are not covered by CI.** Direct-to-Blob upload of a large PDF, end-to-end
answer latency, the refusal of an unauthenticated fetch of a stored object, the queue round-trip,
whether the model actually declines an unanswerable question, and the seeded accounts signing in
at the deployed URL are each verified by hand, and `ARCHITECTURE.md`'s *Manual verification*
records what each of those checks was run against and the numbers it produced. The seventh, a
reviewer's own path through the deployed product, is the one still to be walked: there is no
browser-level test suite, so that path is the one thing no test protects.
