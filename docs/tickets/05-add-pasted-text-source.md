---
id: 05
status: done
depends_on: [04]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Let a user add a pasted-text source and have it indexed

## Satisfies
- **US-6.1** - a text source is created `PENDING`, published to the queue, answered `202`, and becomes `READY` once indexed
- **US-6.2** - a blank body is blocked with a validation error
- **US-4.1** - the notebook list shows each notebook's title and source count, newest first, and only mine
- **US-5.4** - a notebook already holding 20 sources refuses another of either kind with `409`
- **US-5.5** - exhausted delivery leaves the source `FAILED` with a readable reason and no partial document in the store
- **US-5.7** - a document reporting `STATE_FAILED` is a failed step, not a `READY` source
- **US-7.3** - redelivery leaves no duplicate document in the store
- **C-6** - `INDEXING` is the retrying state; the fifth delivery acknowledges and lands in `FAILED`
- **C-12** - idempotency per source, and exactly one File Search store per notebook under concurrent first deliveries
- **C-15** - documents are uploaded with `displayName` equal to the source id
- **C-1** - source routes resolve through the owner-scoped module
- **C-5** - the 50-source-additions-per-day limit, applied using ticket 03's counter

## Preconditions
- Ticket 04 provides the owner-scoped data-access module and the notebook list.
- Ticket 03 provides the authenticated-request helper and the rate-limit counter.
- Ticket 01 provides a proven queue publish-and-consume path and a temporary smoke consumer.

## Touches
- The Prisma schema gains `Source` with the fields the spec's Work objects section names, **including `title`** - the user's title here, the uploaded filename in ticket 07. It is non-empty and bounded like a notebook title, and it is what the source list, the citation panel and ticket 06's projection all render.
- **Every trace of ticket 01's smoke path is deleted here**: the publisher at `app/api/smoke/publish/route.ts`, the consumer at `app/api/queues/smoke/route.ts`, the `smoke` trigger entry in `vercel.json`, the exemption ticket 03's route-table test carries for the publisher, and its entry in ticket 04's non-owned set. Leaving any of them behind leaves an unauthenticated route in the deployed application.
- The cross-tenant route registry from ticket 04, which gains this ticket's source routes.
- The notebook list gains its source count; the notebook view's left pane, framed and left empty by ticket 04, gains a source list rendering each source's status.
- **The add-source dialog**, built here with Paste text as its only tab. Ticket 07 adds the Upload tab beside it, so it must be a dialog with tabs from the start rather than an inline form.

## Provides
- The `Source` entity and its status machine, created and deleted only through its notebook.
- **The ingestion topic and its consumer** - the one path both source kinds take. Ticket 07 adds the PDF branch to this consumer rather than building a second one.
- **A Gemini File Search adapter carrying the five operations this ticket uses**: create a store, delete a store, upload a document, find a store's documents by `displayName` (which also serves the `STATE_*` poll), and delete a document. It is the thin edge over `@google/genai`, and no other module may call the SDK directly.
  Both deletions have their first caller *here*, in this ticket's own consumer, and neither is speculative: C-12's redelivery rule deletes a **document** whose `displayName` is this source's id before uploading afresh, and C-12's claim race has the losing consumer delete the **store** it just created, because `fileSearchStores.create` assigns the name so both consumers must create before either can lose. Tickets 11 and 12 are the user-facing callers of the same two operations, not the tickets that build them.
- The compare-and-swap that claims a notebook's `fileSearchStoreName`, and the delete-by-`displayName`-then-upload rule that makes redelivery safe.
- The per-notebook source cap, enforced wherever a source is created - ticket 07's create-source route reuses it.

## Out of scope
- PDF upload, Blob, and the consumer's Blob branch - ticket 07.
- Live status updates without a reload. Render the status; ticket 06 makes it refresh.
- The failure reason's display and the delete affordance - US-7.2, ticket 11.
- A manual retry control, a sweeper for abandoned rows, and a dead-letter queue. All are explicit non-goals; the queue's redelivery is the only recovery path.
- Editing or renaming a source after creation.

## Verification
- C-12's store race needs a test that runs two consumer invocations against one storeless notebook and asserts a single surviving store - a sequential test passes trivially and proves nothing.
- C-6's two outcomes are separate tests: a non-final delivery leaves the source `INDEXING`, and the fifth lands it in `FAILED`. Drive the delivery count from the consumer's delivery metadata, since Vercel Queues enforces no attempt limit of its own.
- US-5.5's "no partial document remains" is discharged by C-12's delete-before-upload rule; assert it at the store adapter rather than writing a separate cleanup path.
- **US-5.6 is ticket 07's criterion, not this one's, even though this ticket builds most of the machinery it describes** - the store claim, the `displayName` rule, the polling, and the `STATE_ACTIVE` transition are all shared with the PDF path. Pin them here through US-6.1 and US-5.7 for the text path. Ticket 07 pins US-5.6 end to end for the PDF path; do not pre-empt it, and do not leave the shared code untested here on the assumption that it will.

## Record
**Commit:** 322630b

**Decisions:**
- The add-source dialog is the native `<dialog>` opened with `showModal()`, which brings the focus trap, the backdrop and Escape the spec's accessibility rule asks for without a dependency. The spec's Design section names shadcn/ui primitives, but no ticket has installed any and tickets 03 and 04 hand-rolled every control, so the established idiom won - `app/notebooks/[notebookId]/addSourceDialog.tsx:38`.
- The tab strip carries one tab and no selection state: with a single tab there is nothing to switch to, so switching machinery would be code no test could reach. Ticket 07 adds the second tab and the state a second tab requires; what it does not have to do is turn a form on the page into a dialog - `app/notebooks/[notebookId]/addSourceDialog.tsx:51`.
- The paste form's submit button reads "Add to notebook" rather than "Add source", because the dialog's opener owns that name and two identically-named buttons on one screen is what a reader hears - `app/notebooks/[notebookId]/pasteTextForm.tsx:88`.
- A pasted body may carry a NUL byte, which no Postgres text column will hold; the spec bounds the body only by length. Refused rather than stripped, matching the title rule, so what is stored is what was submitted and the reader is told rather than quietly corrected - `lib/sources/pastedTextSource.ts:16`.
- The delivery whose attempts are spent clears the store itself. C-12 says the delete-before-upload rule discharges US-5.5, which holds only while another delivery follows it - and on the fifth there is none, so a document the store gave up on would have stayed there for good - `lib/ingestion/ingestSource.ts:110`.
- A claim that fails outright leaves the store it made rather than deleting it. A claim lost on the way back is indistinguishable from one never written, and deleting then would take the store out from under a notebook that had just started pointing at it; the cost is an empty store nobody reaches - `lib/ingestion/ingestSource.ts:157`.
- The per-notebook cap locks the notebook row with `SELECT … FOR UPDATE` before counting. The spec demands a concurrency argument for the store race (C-12) and is silent on this one, but counting and then writing let two additions arriving together each read nineteen and both be let in - reproduced at twenty-one sources before the lock - `lib/notebooks/notebookStore.ts:144`.
- `console.error` and `console.warn` are the operator channel for a terminally failed ingestion and for a store left behind. The repository has no logger and the spec names none; `prisma/seed.ts` already uses `console`, and on the one delivery nothing rethrows there is otherwise no trace of the cause anywhere - `lib/ingestion/ingestSource.ts:120`.
- The empty source list no longer offers a PDF, because the dialog beside it cannot take one until ticket 07 and each ticket ships to the reviewer's URL as it lands - `app/notebooks/[notebookId]/sourceList.tsx:21`.

**Unresolved:**
- Code review asked for the four ingestion step messages to be passed as sentences at their call sites, removing the lookup map and its key type. Kept the map: it is the one place every sentence a user can be shown on a failed ingestion can be read at once, which is what C-6's "operator-safe message" has to be audited against - `lib/ingestion/ingestSource.ts:32`.
- A counted source-addition attempt is refunded when the notebook is full or not the adder's, but not when the write itself throws. The NUL guard removed the only known way to make it throw, so a general refund-on-throw would be hardening for a case nothing reaches; left until something does.
- `SourceToIngest.errorMessage` is read by a test and by no production code. Left because ticket 06 renders exactly that field, and removing it now only to add it back next ticket is churn.
- The sources route funnels a request body that is a bare string through the paste reader, which answers "Give the source a title." The sibling notebooks route guards a non-object body explicitly. Both refuse with 400 and something to fix, so the difference is only in how well the message describes what was wrong.
