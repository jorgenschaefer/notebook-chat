---
id: 12
status: todo
depends_on: [11]
spec: ../notebooklm-mvp.md
spec_hash: 2055395002a9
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
