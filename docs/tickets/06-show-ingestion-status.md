---
id: 06
status: todo
depends_on: [05]
spec: ../notebooklm-mvp.md
spec_hash: 2925f3917363
---

# Show a source's ingestion status as it changes

## Satisfies
- **US-7.1** - a `PENDING` or `INDEXING` source shows progress and reaches `READY` without a manual reload
- **US-7.4** - a source the queue is retrying shows as in progress rather than as failed, until the fifth attempt fails

## Preconditions
- Ticket 05 provides the `Source` status machine and a source list that renders status.

## Touches
- The notebook view's source list, which currently renders status only on load.
- The cross-tenant route registry from ticket 04, which gains the source-status route.

## Provides
- **An authenticated, owner-scoped JSON route returning one notebook's sources and their statuses**, polled every 2 seconds from the notebook view while any source is non-terminal and stopped once all are `READY` or `FAILED`. It is an owned route like any other: it resolves through the data-access module (C-1), it is covered by ticket 03's route-table test, and it goes into ticket 04's cross-tenant registry. **It returns a projection, never the `Source` row** - id, kind, display name, status, and failure reason only. Serialising the row would put `blobPathname` in a response body, which is exactly what C-14 forbids and what ticket 07's assertion will later catch.
- The status affordances the Design section names: a spinner for `PENDING` and `INDEXING`, a muted check for `READY`.

## Out of scope
- Server-sent events, websockets, or any persistent connection. The spec chose polling deliberately, because it survives serverless cold starts.
- The `FAILED` affordance and its reason text - US-7.2, ticket 11, which owns it together with the delete action it sits beside.
- Any change to what the consumer writes. US-7.4 is satisfied by `INDEXING` already covering the retrying case, not by new state.

## Verification
- US-7.4 is a rendering claim, not a queue claim: assert that a source left `INDEXING` by a failed non-final delivery renders as in progress. The queue behaviour behind it is ticket 05's to pin.
