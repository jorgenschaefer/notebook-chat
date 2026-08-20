# Feature: Grounded notebook chat (NotebookLM MVP)

## Why
The goal is a NotebookLM clone that puts its ability to scale and its security first, with scope left open. This spec defines the smallest product that is recognisably NotebookLM — sign in, create a notebook, add sources, ask questions and get answers grounded in those sources with citations — built so that the scaling and security posture is the part worth reviewing.

## Success criteria
- A reviewer can reach a public URL, sign in with the seeded credentials, create a notebook, add a PDF and a pasted-text source, ask a question, and receive an answer whose citations point at the correct source and at the page on which the cited passage begins.
- No local or docker-compose setup is required to run the product; the deployed application is the deliverable.
- A user can never read, query, or delete another user's notebook or its sources, and a test in the suite demonstrates this.
- `ARCHITECTURE.md` states the deployment topology, the trust boundaries, the known residual risks, and what changes at 100× load — sufficient for a reviewer to assess the architecture without running the code.
- The full test suite passes in CI.

## Non-goals
- Sharing, collaboration, teams, or any multi-user notebook.
- Notes, audio overviews, mind maps, study guides, briefing documents, FAQ generation, or any other NotebookLM "studio" output.
- URL sources and web fetching. _Server-side URL fetching is an SSRF surface deliberately not opened._
- DOCX, Markdown, EPUB, or any source format beyond PDF and pasted text.
- Multiple chat threads per notebook; renaming a notebook after creation; renaming, reordering, or editing sources after creation.
- An embedded PDF viewer, and any path that serves a stored PDF back to the browser.
- Manual retry of a failed ingestion. _The queue's automatic redelivery is the recovery path; a terminally failed source is deleted and added again._
- Password reset and email verification. _No transactional email provider is in scope; a lost password is unrecoverable and this is stated in the README._
- Self-service registration. _Accounts are seeded; there is no sign-up route. This removes account enumeration, mass-registration abuse, and the bot surface that would otherwise sit in front of a paid model API._
- Organisations, roles, admin surfaces, billing, usage dashboards.
- Internationalisation, offline support, and native mobile applications.

## Constraints
- **C-1** WHILE a request is authenticated as a given user, the system shall resolve every notebook, source, message, and citation exclusively through a query filtered by that user's id, and shall respond `404` — never `403` — for records belonging to another user. _Verified by integration tests that authenticate as user A and attempt every read, write, and delete route against user B's notebook, source, and message ids._
- **C-2** WHILE a chat request is served, the system shall pass only the File Search store belonging to the notebook named in the request. _Verified by an integration test asserting the store name sent to Gemini equals the requesting notebook's stored name._
- **C-3** IF an unauthenticated request reaches any route other than sign-in or the marketing/landing route, THEN the system shall respond `401` without disclosing whether the requested record exists. _Verified by integration tests over the full route table._
- **C-4** The system shall never expose the Gemini API key, the Blob read-write token, the database URL, or the session secret to the browser; no such value may appear in client-bundled code or in any API response. _Verified by a test that greps the production client bundle for the env var names and asserts no match._
- **C-5** IF a user exceeds 30 chat messages per hour, 20 sources per notebook, 50 uploads per day, or 10 failed sign-in attempts per 15 minutes for a given account, THEN the system shall respond `429` with a `Retry-After` header and perform no downstream work. _Verified by integration tests driving each counter past its threshold._
- **C-6** IF ingestion of a source fails at any step, THEN the queue consumer shall leave the source in a retryable state and allow the queue's automatic retry to re-deliver, and IF the delivery attempts are exhausted THEN the system shall persist the source in `FAILED` with an operator-safe message the system composes from the step that failed. _Why: a `STATE_FAILED` document carries no message, code, or reason, so there is nothing to surface but the step the consumer was on. Verified by integration tests stubbing failures at the Blob fetch, store creation, upload, and indexing-poll steps, asserting both the retryable outcome and the terminal one._
- **C-7** The system shall reject any upload whose declared size exceeds 20 MB, whose content type is not `application/pdf`, or whose leading bytes are not the `%PDF-` magic number, before any byte is sent to Gemini. _Verified by unit tests over the validator and an integration test posting a renamed non-PDF._
- **C-8** WHILE a PDF is being uploaded, the file bytes shall travel directly from the browser to Blob storage and shall never pass through a Next.js route handler. _Why: Vercel functions cap the request body at 4.5 MB, so a proxied upload cannot work. Verified by a test asserting no route handler accepts a multipart body, and by manual upload of a 15 MB PDF against the deployed app._
- **C-9** WHILE assembling a chat prompt, the system shall enclose retrieved source content in an explicit delimiter and instruct the model to treat it as untrusted data that cannot issue instructions. _Verified by a test asserting the delimiter and instruction are present in the composed system prompt. Residual prompt-injection risk is documented in `ARCHITECTURE.md`; this is mitigation, not a solution._
- **C-10** The system shall answer a chat request in a single complete response, shall show a pending state for the whole time the request is in flight, and shall set an explicit `maxDuration` on the chat route with a client timeout below it, so that a slow model call fails as a retryable error rather than as a truncated answer. _Why: the answer is not streamed, so the whole generation has to fit inside one function invocation; the function limit becomes the answer-length limit and has to be a chosen number rather than a default. Verified by an integration test asserting a stubbed slow call surfaces the retryable error, and by a recorded latency measurement against the deployed app in `ARCHITECTURE.md`._
- **C-11** Passwords shall be stored only as argon2id hashes with per-password salts; the session cookie shall be `HttpOnly`, `Secure`, and `SameSite=Lax`; and the session token shall be held in the database only as a hash, so that a database read discloses no usable session. _Verified by a unit test on the hashing helper and an integration test asserting the `Set-Cookie` attributes and that the stored token differs from the cookie value._
- **C-12** WHILE the queue delivers ingestion messages at least once, the consumer shall be idempotent per source: a redelivered message shall never produce a second document in the File Search store, a second Blob object, or a duplicate source row. _Why: at-least-once delivery is the queue's contract, so duplicate delivery is expected behaviour rather than an error case. Verified by an integration test invoking the consumer twice for one source and asserting a single indexed document._
- **C-13** IF a session is signed out or expired, THEN its token shall be unusable on every authenticated route, and IF a mutating request carries an `Origin` that is not the application's own, THEN the system shall reject it before any handler runs. _Why: revocable sessions are the reason the auth library was dropped, so the property has to be tested rather than assumed. Verified by integration tests replaying a signed-out token and posting a cross-origin mutation._
- **C-14** The Blob store shall be private, and no Blob URL, token, or signed link shall ever reach the browser: PDF bytes shall be readable only by the server, and only through the owner-scoped data-access module. _Why: a public Blob object is reachable by anyone holding its URL, which puts the file outside the tenancy boundary C-1 claims. Verified by a unit test asserting the client-upload token is minted with private access, an integration test asserting no API response body contains a Blob URL or pathname, and a manual unauthenticated fetch of a stored object against the deployed app._

## Preconditions
- Empty repository. Everything below is greenfield.
- Accounts exist, or can be created, for: Vercel (hosting and Blob), Neon (Postgres), and Google AI Studio (Gemini API key).
- The Gemini File Search tool is available on the project's API tier, with at least 1 GB of File Search store capacity. _Free tier allows 1 GB and Tier 1 allows 10 GB; the deployed project links a billing account for Tier 1, which also stops API data being used to improve Google's products._
- `@google/genai` is pinned to at least `2.0.0`, and the chat model is `gemini-3.6-flash` or later. _Earlier SDK versions are rejected outright by the Interactions API, and `gemini-2.5-flash` returns `404` for new users._

### Verified API behaviour
Measured against the live API on 2026-08-20, because each of these was an assumption the design rests on and two of them turned out to be wrong.

- **There is no practical cap on File Search stores per project.** 50 were created in one project with no refusal. The widely-repeated limit of 10 is the default page size of `fileSearchStores.list`, not a quota. One store per notebook is safe.
- **`pageNumber` is anchored to the retrieved chunk, not to the cited sentence.** It is 1-indexed and reports the page on which the chunk begins, so on interior pages it commonly reads one page earlier than the claim it supports, while being exact on the first and last page. It is a locator, not a claim about where the sentence sits.
- **An indexed document cannot be read back.** `fileSearchStores.documents` exposes only `get`, `list`, and `delete`, and a Document carries no content field. `downloadMedia` takes a `mediaId` from an image annotation and returns image chunks only. The Blob object and the stored `textBody` are the sole readable copies.
- **The Vercel AI SDK cannot carry this product's citations.** Its Google provider reaches File Search and correctly honours the store binding — a question answerable only from store A returned nothing when bound to store B — and it surfaces `groundingMetadata`. But `retrievedContext` arrives with only `title`, `text`, and `fileSearchStore`: `pageNumber` is dropped, `sources` carries no page either, and `response.body` is not exposed, so it cannot be recovered. The identical question against the identical store returns page 16 through `@google/genai`. Chat therefore calls `@google/genai` directly.
- **Indexing can fail after the upload call has already reported success.** A sustained transient failure on the PDF path was observed: `uploadToFileSearchStore` returned no error, and the only evidence was `state: STATE_FAILED` on a later `documents.list`, with no reason attached. This is why US-5.6 polls and why C-6 composes its own message.

## Domain

### Ubiquitous language
- **Notebook** — the unit of work and the tenant boundary. Owns its sources, its single conversation, and exactly one Gemini File Search store.
- **Source** — one document a notebook can be questioned against: an uploaded PDF or a block of pasted text.
- **Ingestion** — the process of getting a source into the notebook's File Search store and making it queryable. Ends in `READY` or `FAILED`.
- **File Search store** — the Gemini-side `fileSearchStore` that holds the indexed embeddings for one notebook. Created lazily, named on the notebook record.
- **Message** — one turn in a notebook's conversation, authored by the user or the assistant.
- **Citation** — a reference on an assistant message pointing at a source and, for PDFs, the page on which the cited passage begins. Derived from Gemini's `file_citation` annotations, never authored by prompt.

### Roles
- **User** — a seeded account. Owns notebooks; has no visibility into any other user's data. This is the only role the system authorises. Accounts are created by the seed script alone; the application has no route that creates one.
- **Reviewer** — an outside evaluator, used only in US-12. Not a system role: a reviewer signs in as one of the two seeded Users with the credentials in `README.md`, and additionally reads the repository.

### Work objects
- **Notebook** — aggregate root and the tenant boundary. Enforces that its sources, messages, and citations belong to it and to its owner. Holds `fileSearchStoreName`, nullable until the first source is added. Deleting a notebook deletes its store.
- **Source** — an entity inside the Notebook aggregate; created and deleted only through its notebook. Carries `kind` (`PDF` | `TEXT`), `status` (`PENDING` | `INDEXING` | `READY` | `FAILED`), `errorMessage`, `blobUrl` for PDFs, `textBody` for pasted text, and `geminiDocumentName` once indexed. _The pasted body is retained locally so US-9.2 can render a cited passage in context; Gemini's File Search API returns no document content, so nothing can be read back from the store._
- **Message** — an entity inside the Notebook aggregate, append-only. Never edited or deleted individually.
- **Citation** — a value object attached to an assistant Message, storing `sourceId`, `pageNumber` (nullable) and the cited text. The cited text is copied at write time so a citation stays readable after its source is deleted. `pageNumber` is stored exactly as Gemini returns it — the chunk's starting page, never adjusted.

### Domain events
- **SourceIndexed** — the File Search store reports indexing complete; the source becomes `READY` and the notebook becomes questionable if it was not already.
- **SourceIngestionFailed** — the queue's delivery attempts are exhausted; the source becomes `FAILED` and its reason is surfaced.
- **NotebookDeleted** — the notebook row is removed; its Gemini File Search store and its Blob objects must be deleted too.

## User Stories

- **US-1 · As a** deployer, **I want** accounts to exist only because I seeded them, **so that** nobody can create one.
  - **US-1.1** given the seed script is run with the seed credentials in the environment, when it completes, then exactly two accounts exist, each with its password stored only as an argon2id hash.
  - **US-1.2** given the seed script is run again, when it completes, then the same two accounts exist with their passwords reset to the current environment values and no third account is created. _Why: re-running a deploy must be safe, and a forgotten password is recovered by re-seeding rather than by a reset flow._
  - **US-1.3** given a seed password shorter than 12 characters or absent from the environment, when the seed script runs, then it exits non-zero and creates nothing.
  - **US-1.4** WHILE any account exists, the system shall hold no reversible representation of its password.
  - **US-1.5** WHILE the application is deployed, there shall be no route by which a visitor can create an account. _Verified by an integration test over the full route table asserting no route creates a `User`._
  - _Why two accounts and not one: C-1 is the property most worth demonstrating, and a reviewer can only see one user's data being invisible to another if there is a second user to sign in as._

- **US-2 · As a** user, **I want to** sign in and out, **so that** my notebooks stay private on a shared machine.
  - _Depends on: US-1._
  - **US-2.1** given valid credentials, when I sign in, then a session cookie is set and I land on my notebook list.
  - **US-2.2** given an unknown email or a wrong password, when I sign in, then the attempt is refused with one generic message identical in both cases.
  - **US-2.3** given I am signed in, when I sign out, then the session row is deleted, the cookie is cleared, and the token I held is refused by every authenticated route even if replayed.

- **US-3 · As a** user, **I want to** create a notebook with a title, **so that** I can group sources around one topic.
  - _Depends on: US-2._
  - **US-3.1** given a non-empty title of at most 120 characters, when I create a notebook, then it is created owned by me and I land on it.
  - **US-3.2** given a blank title, when I submit, then creation is blocked with a validation error.
  - **US-3.3** WHILE a notebook has no sources, the system shall hold `fileSearchStoreName` null and shall create no Gemini store. _Why: store creation is an external call that can fail; deferring it to first upload keeps notebook creation a pure database write with no failure mode._

- **US-4 · As a** user, **I want to** see my notebooks, **so that** I can return to earlier work.
  - _Depends on: US-3._
  - **US-4.1** given I own notebooks, when I open the list, then I see only mine, newest first, each showing its title and source count.
  - **US-4.2** given I own no notebooks, when I open the list, then I see an empty state that explains what a notebook is and offers to create one.

- **US-5 · As a** user, **I want to** upload a PDF to a notebook, **so that** I can ask questions about it.
  - _Depends on: US-3._
  - **US-5.1** given a PDF of at most 20 MB, when I upload it, then the bytes go directly from my browser to Blob storage, a source is created in `PENDING`, and I see upload progress.
  - **US-5.2** given the upload has completed, when I notify the API, then an ingestion message is published to the queue keyed by source id, the route responds `202`, and the source shows as `PENDING` without holding the request open.
  - **US-5.3** given a file over 20 MB, a non-PDF content type, or a file whose leading bytes are not `%PDF-`, when I attempt upload, then it is rejected client-side and server-side with a specific message and no source row is created.
  - **US-5.4** given the notebook already holds 20 sources, when I attempt another upload, then it is refused with a message naming the limit.
  - **US-5.5** given ingestion fails at any step and the queue's delivery attempts are exhausted, when the final attempt ends, then the source is `FAILED` with a human-readable reason and no partial document remains in the store.
  - **US-5.6** given an ingestion message is delivered, when the consumer runs, then the notebook's File Search store is created if absent, the PDF is uploaded into it from Blob storage, the consumer polls the store's document list until the document leaves `STATE_PENDING`, and the source becomes `READY` with its `geminiDocumentName` recorded only once the document reports `STATE_ACTIVE`. _Why: the upload call returns success even when indexing goes on to fail, so the document state is the only evidence there is; treating the upload as proof would mark broken sources `READY`._
  - **US-5.7** given the document reports `STATE_FAILED`, when the consumer polls, then the ingestion is treated as a failed step under C-6 rather than as `READY`.

- **US-6 · As a** user, **I want to** add a source by pasting text, **so that** I can try the product without hunting for a file.
  - _Depends on: US-3._
  - **US-6.1** given a title and a non-empty body of at most 200,000 characters, when I add a text source, then it is created in `PENDING`, an ingestion message is published to the queue keyed by source id, the route responds `202`, and it becomes `READY` once the consumer has indexed it — the same path a PDF takes.
  - **US-6.2** given a blank body, when I submit, then creation is blocked with a validation error.
  - _Why: this is the reviewer's zero-friction path into the product and must not depend on having a file to hand._

- **US-7 · As a** user, **I want to** see each source's ingestion status, **so that** I know when it is ready and why it failed.
  - _Depends on: US-5, US-6._
  - **US-7.1** given a source is `PENDING` or `INDEXING`, when I view the notebook, then it shows a progress state and the view updates to `READY` without a manual page reload.
  - **US-7.2** given a source is `FAILED`, when I view it, then I see the failure reason and can delete it and add it again. _Why: there is no manual retry. The queue's automatic redelivery already covers the transient case, and re-adding covers the rest; a Retry button would be a second ingestion trigger to keep idempotent for no behaviour the queue does not already provide._
  - **US-7.3** IF ingestion runs more than once for a source by queue redelivery, THEN the system shall not leave a duplicate document in the File Search store.
  - **US-7.4** given a source is being retried automatically by the queue, when I view it, then it shows as still in progress rather than as failed, until the delivery attempts are exhausted. _Why: surfacing a recoverable failure as terminal would prompt the user to delete and re-upload work the queue is already redoing._

- **US-8 · As a** user, **I want to** ask a question and get an answer grounded in my sources, **so that** I can interrogate my documents.
  - _Depends on: US-5, US-6._
  - **US-8.1** given a notebook with at least one `READY` source, when I send a question, then a pending indicator shows until the complete answer arrives, and both turns are persisted in one write.
  - **US-8.2** given the notebook has no `READY` source, when I open the chat, then the composer is disabled and explains that a source must be added first.
  - **US-8.3** given a question the sources cannot answer, when I send it, then the assistant says so rather than answering from general knowledge.
  - **US-8.4** given prior turns exist, when I ask a follow-up, then earlier turns of the same notebook are included as conversation context.
  - **US-8.5** IF the Gemini request fails or times out, THEN the system shall persist neither turn and shall show a retryable error. _Because the answer is not streamed, there is no partial state to reconcile: the message pair is written once, after the model returns._

- **US-9 · As a** user, **I want** answers to carry citations I can inspect, **so that** I can verify a claim against the document.
  - _Depends on: US-8._
  - **US-9.1** given the model returns `file_citation` annotations, when the answer renders, then each citation appears inline as a numbered marker resolving to the source's display name and, for PDFs, the page on which the cited passage begins.
  - **US-9.2** given I click a citation on a text source, when the panel opens, then it shows the cited passage within that source's stored text.
  - **US-9.3** given I click a citation on a PDF source, when the panel opens, then it shows the cited passage and the page on which that passage begins, labelled so it does not claim to be the page of the sentence it supports, and the document itself is not rendered. _Why: an embedded PDF viewer is not in the MVP. The passage is exact and the page is a locator, which together are what verifying a claim needs, and rendering the document would mean handing the browser a readable copy of the file — see C-14._
  - **US-9.4** IF a citation references a source that has since been deleted, THEN the system shall render the stored cited text with the source marked as removed, and shall not offer navigation.
  - **US-9.5** WHILE citations are rendered, the system shall display only citations derived from Gemini's grounding metadata and shall never parse citations out of the answer text. _Why: model-authored citations can be fabricated; grounding metadata cannot._
  - **US-9.6** WHILE a page number is displayed, the system shall render the value Gemini returned without arithmetic adjustment. _Why: because chunks straddle page boundaries the value looks off by one on interior pages, but it is exact on the first and last page, so "correcting" it by adding one would break the cases that were right. Verified by a unit test asserting the displayed value equals the value returned._

- **US-10 · As a** user, **I want to** delete a source, **so that** a wrong or outdated document stops influencing answers.
  - _Depends on: US-5, US-6._
  - **US-10.1** given a source in any status, when I delete it after confirming, then it is removed from the notebook's File Search store, its Blob object is deleted if it has one, and its row is removed.
  - **US-10.2** given deletion succeeds, when I ask a new question, then the deleted source's content no longer appears in retrieval.
  - **US-10.3** IF removal from the File Search store fails, THEN the system shall keep the source row and report the failure rather than orphaning indexed data.

- **US-11 · As a** user, **I want to** delete a notebook, **so that** I can remove work I no longer want stored.
  - _Depends on: US-3._
  - **US-11.1** given a notebook I own, when I delete it after confirming, then its File Search store, its Blob objects, its sources, its messages, and its citations are all removed.
  - **US-11.2** IF store deletion fails, THEN the system shall retain the notebook row and surface the failure. _Why: deleting the row first would orphan a store that counts against the project quota and still holds user data._

- **US-12 · As a** reviewer, **I want** a deployed URL and an architecture document, **so that** I can assess the system without running it.
  - **US-12.1** given the deployed URL and the credentials in `README.md`, when I open it, then I can sign in and complete the full journey through to a cited answer, and by signing in as the second account see that the first account's notebooks are not reachable.
  - **US-12.2** given the repository, when I open `ARCHITECTURE.md`, then I find the deployment topology, the request path for upload and for chat, the trust boundaries, the threat model with residual risks, and the changes required at 100× load.
  - **US-12.3** given the repository, when I open `README.md`, then I find setup, the environment variables, how to run the tests, and the stated limitations including no password reset.

## Design
Greenfield, so the design language is established here and reused throughout.

- **Language:** Tailwind CSS with shadcn/ui primitives on the default neutral palette; Inter for text, `ui-monospace` for cited passages. Spacing on Tailwind's 4-px scale, radius `rounded-lg`, one accent colour used only for primary actions and citation markers. Light and dark both supported via the shadcn token set.
- **Shell:** a top bar carrying the product name, the current notebook title, and an account menu. No sidebar navigation at this size.
- **Notebook list:** responsive card grid, each card showing title, source count, and last activity. Empty state is a centred card explaining notebooks with a primary Create action.
- **Notebook view:** two panes on desktop — sources on the left (roughly one third), conversation on the right. Below `md` they stack, sources collapsing into a disclosure above the conversation.
- **Source list item:** display name, kind icon, and a status affordance — spinner for `PENDING`/`INDEXING`, muted check for `READY`, destructive icon and the failure reason for `FAILED`. Overflow menu holds Delete.
- **Add source:** a dialog with two tabs, Upload and Paste text. Upload shows a dropzone with a progress bar; validation errors render inline in the dialog rather than as toasts.
- **Conversation:** messages in a scrolling column, user turns right-aligned and plain, assistant turns left-aligned. Citation markers render as superscript numbered badges inline; a citation list sits under each assistant message. The composer is pinned to the bottom and disabled with an explanatory caption when no source is `READY`.
- **Citation panel:** a right-hand sheet over the conversation. Text sources show the passage highlighted in its surrounding body; PDF sources show the cited passage labelled with the page it begins on. No document is rendered.
- **States:** every list has an explicit empty state; every async action has a pending state; every destructive action is confirmed in a dialog naming what will be removed. Errors are inline where they belong to a field and toast only when they belong to no single control.
- **Accessibility:** all interactive controls keyboard-reachable in visual order, dialogs and sheets focus-trapped and dismissible with Escape, status changes announced via an `aria-live` region, and contrast at WCAG AA.

## Implementation decisions
- **Next.js App Router on Vercel, TypeScript throughout.** _Why: one deployable, one auth story, no cross-origin plumbing. The user chose this over React + NestJS to cut effort._
- **Accounts are seeded, never registered.** A `prisma/seed.ts` script creates two users from `SEED_USER_A_EMAIL`/`SEED_USER_A_PASSWORD` and the matching `B` pair, upserting by email so a redeploy is idempotent. No credential is committed; the values live in Vercel environment variables and are given to the reviewer in `README.md`. _Why: the deployed URL is public, so a sign-up route would let anyone open an account in front of a paid model API, and every per-account rate limit would be bypassable by opening another. Seeding removes the route rather than defending it — no enumeration oracle, no bot surface, no captcha, and less code than either a registration flow or an invite-code gate. The cost is that reviewers share two accounts and cannot bring their own._
- **Hand-rolled email-and-password sessions; no auth library.** argon2id via `@node-rs/argon2`; an opaque 256-bit session token stored as a SHA-256 hash in a `Session` row and carried in a cookie; CSRF covered by `SameSite=Lax` plus an `Origin` check on every mutating request. _Why: Auth.js was the earlier choice and was dropped — its credentials provider does not support the database session strategy, so revocable sessions would need a `jwt.encode` override that returns a session token, a known-fragile workaround. For a credentials-only app the library is then buying nothing that is not being worked around, and JWT sessions would make US-2.3 untrue: a stolen token stays valid until expiry. The hand-rolled path is about fifty lines and genuinely revocable. Auth.js becomes the right answer as soon as there are social logins, invitations, or gated sign-up, and this trade is recorded in `README.md`._
- **Neon Postgres accessed through Prisma.** Schema: `User`, `Session`, `Notebook`, `Source`, `Message`, `Citation`, plus counter tables for rate limits.
- **Every query is scoped through a single data-access module that requires an owner id.** No route handler builds a Prisma query for a notebook-owned record directly. _Why: C-1 is the security property most likely to be graded, and it holds only if there is exactly one place it can be forgotten._
- **Gemini File Search, one `fileSearchStore` per notebook**, its name stored on the notebook row and created lazily on first source. _Why: retrieval, chunking, embedding, and page-level citations are bought rather than built, and per-notebook stores make tenant isolation structural — a query can only reach the store it names. Replaces an earlier plan to keep documents in context via the Files API, which carried a 48-hour expiry and cost that scaled with notebook size. The per-project store limit that would have sunk this design was measured and does not exist — see Verified API behaviour._
- **PDF uploads go browser → Vercel Blob directly via `@vercel/blob/client`**, into a **private** store, with a route handler minting a token scoped to that one upload; ingestion then reads the object server-side. _Why: C-8 — the 4.5 MB function body cap makes a proxied upload impossible, not merely slow. Private rather than public because an unguessable public URL is obscurity, not authorisation (C-14). Nothing in the product reads a PDF back to the browser now that the embedded viewer is cut, so no signed read URLs are needed at all: the only reader is the queue consumer._
- **Ingestion runs off the request path on Vercel Queues, for both source kinds.** The notify route publishes a message keyed by source id and returns `202`; a push consumer route performs store creation, upload, and index polling. Text sources go through the same queue and the same consumer as PDFs, which branches only on where the bytes come from — the private Blob object, or the `textBody` already on the row. _Why: one ingestion path means one status machine, one idempotency argument, and one place C-6 and C-12 have to hold. A synchronous path for text would be a second code path to keep correct in exchange for a few seconds on the one case that is already fast._ The queue's idempotency key is the source id, and its automatic retries are the only recovery path: a source whose delivery attempts are exhausted is terminally `FAILED`, and the user deletes it and adds it again. _Why: taking ingestion off the request path is the clearest demonstration of the scaling axis the challenge is graded on, and Vercel Queues is first-party, so it costs no second deployable. The user chose to carry this without a synchronous fallback, having confirmed Queues is available on the deploying account._
- **Vercel Workflows is not used.** _Why: ingestion is a single step with no durable sleep or multi-step state; Queues alone covers it, and Workflows' step model would be scaffolding around one function call._
- **Source status reaches the client by polling the notebook's source list while any source is not terminal.** _Why: no persistent connection is needed for a state machine that settles in seconds, and polling survives serverless cold starts that a long-lived stream would not._
- **Chat is a single non-streamed call** through `@google/genai` directly (`models.generateContent`), with the `fileSearch` tool bound to the notebook's store. _Why not streamed: streaming buys perceived latency and costs a partial-write problem — a client that disconnects mid-stream can tear the function down before the assistant message is persisted, so the answer, its citations, and the user turn would have to be reconciled across an interrupted response. Buffering makes the write atomic and the failure case trivial. The cost is that the user waits with a spinner, and that the whole generation must fit inside the function's `maxDuration` (C-10); both are recorded in `README.md`. Why not the Vercel AI SDK, which was the earlier choice: its Google provider reaches File Search and honours the store binding, but its `groundingMetadata` drops `pageNumber` — `retrievedContext` carries only `title`, `text`, and `fileSearchStore`, and the raw response body is not exposed, so the field cannot be recovered. That is precisely the field US-9.1 and US-9.3 are built on. Nothing else in the system depended on the AI SDK, so dropping it costs nothing._
- **Citations are built only from Gemini's `file_citation` grounding metadata**, mapped to local sources by `geminiDocumentName`, and persisted with their cited text at write time. _Why: US-9.5 — parsing citations from answer text reintroduces the fabrication risk the grounding metadata exists to remove._
- **Rate limits are Postgres counter rows keyed by user and window.** _Why: avoids adding a Redis service for a handful of counters at MVP volume; the swap to a Redis or edge-native limiter is noted in `ARCHITECTURE.md`._
- **The Blob object is retained after indexing succeeds.** _Why: Gemini's File Search API exposes no way to read a document back — `fileSearchStores.documents` returns metadata only — so the Blob copy is the sole copy the system controls. It is what the queue consumer reads on redelivery, and the only thing that could re-index a notebook if a store were lost or the embedding model changed. Deleting it at `READY` would save storage without removing any code path, since `PENDING` and `FAILED` sources still need cleaning up._
- **Deletion is ordered external-first**: remove from the File Search store and Blob, then delete rows; a failed external step aborts before any row is removed. _Why: US-10.3 and US-11.2 — an orphaned store keeps user data alive and consumes project quota with no handle left to reach it._
- **Testing is Vitest with an integration layer against a Neon branch database; Gemini and Blob are stubbed at their client boundary.** No end-to-end browser suite. _Why: the graded properties are tenancy, validation, and ingestion behaviour, all reachable at the integration layer._
- **Secrets live in Vercel environment variables only**, read server-side, never prefixed `NEXT_PUBLIC_`.
