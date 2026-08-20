---
id: 11
status: todo
depends_on: [09, 06, 10]
spec: ../notebooklm-mvp.md
spec_hash: 2925f3917363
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
