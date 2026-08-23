---
id: 11
status: done
depends_on: [09, 06, 10]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Let a user delete a source from a notebook

## Satisfies
- **US-10.1** - deletion after confirmation removes the document from the store, the Blob object if one exists, and the row
- **US-10.2** - a deleted source's content no longer appears in retrieval
- **US-10.3** - a failed store removal keeps the row and reports the failure rather than orphaning indexed data
- **US-7.2** - a `FAILED` source shows its reason and can be deleted and added again
- **C-1** - deletion resolves through the owner-scoped module

## Preconditions
- Ticket 05 provides the Gemini File Search adapter, including document deletion and lookup by `displayName` - both already exist, because C-12's redelivery rule needed them. Ticket 07 provides the Blob adapter's object deletion. Ticket 10 provides the confirmation dialog.
- Ticket 08 provides the chat path US-10.2 asserts against.
- Ticket 09 provides `Citation`, whose stored text must survive its source (US-9.4).

## Touches
- The source list item's overflow menu, and the `FAILED` affordance ticket 06 deliberately left to this ticket.
- The owner-scoped data-access module, which gains source deletion.
- The cross-tenant route registry from ticket 04, which gains the delete route.
- The confirmation dialog ticket 10 built, reused unchanged.

## Provides
- External-first deletion ordering - store, then Blob, then the row - with a failed external step aborting before anything is removed. Ticket 12 follows the same ordering for a whole notebook.

## Out of scope
- Deleting the citations that reference this source. US-9.4 requires them to survive with their stored text and render as removed; cascading them away would break it.
- Bulk or multi-select deletion.
- A retry control for a failed source. Deleting and re-adding is the recovery path by design.
- Undo or a trash state.

## Verification
- **A source can hold a document in the store while its `geminiDocumentName` is still null** - the consumer died between the upload returning and the row being written, which is the case C-12's delete-before-upload rule exists for. Deletion must fall back to ticket 05's delete-by-`displayName` rather than skipping the store call when the column is empty, or exactly the orphan US-10.3 guards against survives.
- **US-10.2 is discharged by US-10.1's assertion that the document-delete call was made.** Retrieval happens inside Gemini and the adapter is stubbed in tests, so a second test asserting the content is gone would be asserting the stub. Do not write one.
- US-10.1 must cover a source whose upload never completed: the pathname exists, the object does not, and a missing object is *already deleted*, not an error. This is the US-5.9 case reaching its recovery path.
- US-10.3's ordering is the point - assert the row survives when store removal fails. A test that only checks the error surfaces would pass on an implementation that deleted the row first.

## Record
**Commit:** ac16789

**Decisions:**
- Deletion never reads `geminiDocumentName`; it removes by the display name the document was uploaded under, which is the source's own id. Rejected branching on the column, because null does not mean nothing is indexed and two paths would be two things to keep right - `lib/sources/deleteSourceFromNotebook.ts:57`.
- US-10.3 names only the store, but a failed Blob removal aborts the deletion too, per the spec's "a failed external step aborts before any row is removed" - `lib/sources/deleteSourceFromNotebook.ts:77`.
- A failed external step answers `503`, following the chat route's precedent for an upstream failure the reader may retry rather than a bare `500`. The spec sets no status - `app/api/sources/[sourceId]/route.ts:33`.
- A `404` from the delete route reads to the browser as deleted rather than as a failure: the source is not in the notebook, which is what was asked for, and a reader who confirmed twice or deleted it in another tab would otherwise be told to try a third time - `app/notebooks/[notebookId]/deleteSourceFromBrowser.ts:36`.
- `deleteSourceFromBrowser` keeps the house shape of a self-contained API function rather than sharing the 204-or-message reading it now has in common with `clearConversationFromBrowser`. Rejected extracting it: every one of these carries its own wording, timeout and outcome names, and ticket 12 adds the third before a shape is settled - `app/notebooks/[notebookId]/deleteSourceFromBrowser.ts:22`.
- Deleting a source while its consumer is working was left orphaning a document that went on grounding answers, because the deletion looks in the store before the upload lands. `recordSourceIndexed` now reports whether a row was still there and the consumer takes its own document back out. This reaches into ticket 05's consumer, which is where the defect lives, and US-10.1's "a source in any status" is what puts an `INDEXING` source in scope - `lib/ingestion/ingestSource.ts:98`.
- After a successful deletion the reader is put on the sources list. The menu they pressed in goes with its row, so the closing dialog hands focus back to an element no longer on the page - `app/notebooks/[notebookId]/sourceList.tsx:36`.

**Unresolved:**
- This ticket shipped without a quality review. Only the code review was run, once, at the operator's instruction as a deliberate trade against a deadline - so nothing independently checked that what was built is what the cited criteria asked for, beyond the tests written against them here.
