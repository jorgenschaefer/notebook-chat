---
id: 12
status: done
depends_on: [11]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Let a user delete a notebook and everything it holds

## Satisfies
- **US-11.1** - deletion after confirmation removes the store, the Blob objects, the sources, the messages, and the citations
- **US-11.2** - a failed store deletion retains the notebook row and surfaces the failure
- **C-1** - deletion resolves through the owner-scoped module

## Preconditions
- Ticket 11 established external-first deletion ordering for a single source; this ticket applies the same rule to the aggregate.
- Ticket 07 provides the Blob adapter, whose object deletion US-11.1 needs for every stored PDF; ticket 10 provides the confirmation dialog.

## Touches
- The notebook list and the notebook view, which gain the delete action.
- The owner-scoped data-access module, which gains notebook deletion.
- The Gemini File Search adapter from ticket 05, which already has store deletion - built there for C-12's claim race, and reused here unchanged to delete the store of the notebook being removed. Do not add it; it exists.
- The Blob adapter from ticket 07. Delete the notebook's objects by iterating its sources rather than by prefix: the source rows are the record of what exists, and a prefix sweep would delete by a naming convention instead of by ownership.
- The cross-tenant route registry from ticket 04, which gains the delete route.

## Provides
- Deletion of the whole Notebook aggregate, including the Gemini store the notebook owns.

## Out of scope
- Soft deletion, an archive state, or undo.
- Bulk deletion of notebooks.
- Reusing a deleted notebook's File Search store.

## Verification
- US-11.2 is the same shape as US-10.3 and fails the same way: assert the row survives a failed store deletion. An orphaned store keeps user data alive with no handle left to reach it, which is why the ordering is external-first.
- A notebook that never got a store - `fileSearchStoreName` still null, US-3.3 - must delete cleanly. That is the common case for an empty notebook and the easiest one to crash on.

## Record
**Commit:** e0e0a37

**Decisions:**
- The stored files go before the search index, which reverses ticket 11's store-then-Blob ordering for the aggregate. Deleting a store cannot be asked for twice, so a store removed before a file that then refused to go would leave the notebook naming an index that is gone and every retry failing on its first step - `lib/notebooks/deleteNotebook.ts:62`.
- A store the API says it does not hold now counts as already gone rather than as a refusal, which changes ticket 05's adapter that this ticket said it would reuse unchanged. Without it the lost answer to a successful deletion leaves a notebook nobody can ever delete - `lib/gemini/fileSearchStore.ts:52`.
- Neither refusal says "nothing was deleted": by the time the index step fails, files may already be gone. What is true either way is that the notebook is still there and asking again finishes it - `lib/notebooks/deleteNotebook.ts:14`.
- A reader is put on the list of notebooks by `replace` rather than `push` whichever place they deleted from. On the list that is a self-replace and the refresh drops the card; on the notebook it keeps a page with nothing behind it out of the Back history. The spec says nothing about where a reader lands - `app/notebooks/deleteNotebookMenu.tsx:41`.
- The menu that offers the deletion hangs off the notebook's name in the top bar, so the shell now takes the notebook rather than its title alone. The panes below are about what a notebook holds; this acts on the whole of it - `app/notebooks/appShell.tsx:33`.
- Ticket 11 left the third copy of the browser-side removal protocol to this ticket to settle. Deleting a source and deleting a notebook now share one asking; clearing a conversation deliberately keeps its own, because a notebook that is not there is not a conversation that was cleared - `app/notebooks/askTheServerToRemove.ts:14`.

**Unresolved:**
- This ticket shipped without a quality review. Only the code review was run, once, at the operator's instruction as a deliberate trade against a deadline - so nothing independently checked that what was built is what the cited criteria asked for, beyond the tests written against them here.
- A PDF uploaded to a notebook in one tab while it is being deleted in another can leave its Blob object with no row naming it: the sources are read before the external removals, and a source created after that read is cascaded away with the notebook. Left standing because both fixes are worse than the leak - holding a database transaction across the external calls is something this codebase never does, and a sweep after the rows are gone re-creates the same orphan whenever it fails. The object is private and unreachable; nothing of it leaves the tenancy boundary.
- Deleting a notebook from the list leaves the reader's focus at the top of the document: the card they pressed in unmounts with the refreshed list, and the shared menu cannot reach the list to put them down on it. The source list does this work for its own rows; doing it here needs a focus target plumbed through both callers, which was judged not worth the deadline.

