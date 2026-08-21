---
id: 06
status: done
depends_on: [05]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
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

## Record
**Commit:** e4582f1

**Decisions:**
- The list read answers `null` for a notebook that is not the reader's rather than an empty list, read through the notebook in one query; rejected asking twice (notebook, then sources), which is a second round trip on a route polled every two seconds - `lib/notebooks/notebookStore.ts:180`.
- `ListedSource` names the five fields a source leaves the server in, and is now the only shape it leaves in: `Source` and its column set went with `createdAt`, which nothing read. Rejected serialising the row-shaped type, which would have put `createdAt` on the wire and carried whatever column came next - `lib/notebooks/notebookStore.ts:80`.
- The status word stays visible beside the new spinner and check. The Design section describes the item's affordance as an icon, but the `FAILED` icon and its reason belong to ticket 11, and dropping the words now would leave a failed source blank until then - `app/notebooks/[notebookId]/sourceList.tsx:79`.
- The list is an `aria-live` region, which the Design section asks for and this is the first ticket where a status changes without a reload. Wrapped around the empty state too, since a region introduced together with its content announces nothing - `app/notebooks/[notebookId]/sourceList.tsx:20`.
- A question carries a ten-second deadline of its own. The spec sets none for this route; without one a hung connection would be waited on for the life of the tab and nothing would be asked after it, because the next question is booked when the last is answered - `app/notebooks/[notebookId]/getSourcesInNotebookFromBrowser.ts:16`.
- The watch ends on `401` and `404` alone. Rejected treating every refusal in the four hundreds as final: a limit to wait out is answered `429` elsewhere in this application, and ending the watch on one would freeze the pane for as long as the tab is open - `app/notebooks/[notebookId]/getSourcesInNotebookFromBrowser.ts:36`.
- The cross-tenant registry now accounts for every method each route answers rather than every route. Adding the polled `GET` to a route already registered for `POST` would otherwise have been accounted for by a table it was never in - `tests/integration/crossTenantAccess.test.ts:230`.

**Unresolved:**
- Review asked for a cap, a backoff, and a `document.visibilityState` gate on the polling, since a source stranded in `PENDING` is asked after every two seconds for as long as its notebook is open. Left as it is: the cadence and the stopping rule are what this ticket was given, and changing either is a decision about the product rather than a defect in building it.
- Review asked for the notebook and its sources to be read in one query on page render rather than two. Left as it is: the page needs the title before it needs the list, and the second read is what catches a notebook that goes between them.
- Review asked for a test file beside `useSourcesInNotebook.ts` rather than exercising it through the list. Left as it is: the hook has one caller and its behaviour is the list's behaviour, so a harness of its own would pin how the watch is built rather than what a reader sees.
- Review asked for the polled list to be parsed row by row rather than checked for being a list. Left as it is: our own route composes it, the type is shared with the route that does, and a parser here would be a second reading of a shape with one producer.
