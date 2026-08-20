---
id: 05
status: todo
depends_on: [04]
spec: ../notebooklm-mvp.md
spec_hash: 2925f3917363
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
