---
id: 10
status: done
depends_on: [09]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Let a user clear a notebook's conversation

## Satisfies
- **US-8.6** - clearing after confirmation deletes every message and citation, leaves the sources untouched, and readies the composer

## Preconditions
- Ticket 09 provides `Citation`; ticket 08 provides `Message` and the conversation UI.

## Touches
- The conversation header, which gains an overflow menu.
- The owner-scoped data-access module, which gains the clear operation.
- The cross-tenant route registry from ticket 04, which gains the clear route.

## Provides
- Clearing as the single exception to messages being append-only: the whole conversation goes at once, and nothing edits or removes an individual turn.
- **The confirmation dialog every destructive action shares** - this is the first one, and the Design section requires the rest to look identical. It names what will be removed rather than asking a generic "are you sure"; tickets 11 and 12 reuse it.

## Out of scope
- Deleting or editing an individual message. The exception is deliberately whole-conversation only.
- Archiving, exporting, or restoring a cleared conversation.
- Any history window or summarisation. Clearing is the recovery path *because* the spec declined to build those.

## Verification
- Assert the sources survive. The criterion says so explicitly because a cascade written from the notebook down is the obvious way to get this wrong.

## Record
Commit `fcafdc3`.

### Decisions
- Put the clearing on its own `DELETE /api/notebooks/[notebookId]/conversation` rather than adding `DELETE` to the existing `chat` route: what is being removed is the conversation, while the chat route carries a 60-second `maxDuration` and the per-hour question limit, neither of which clearing shares. Rejected `POST .../chat/clear`, since the resource is already addressable and the cross-site check covers every mutating method alike.
- The spec is silent on whether clearing is rate-limited. It is not: C-5 enumerates the limited actions - chat messages, source additions, sign-in - and clearing is not among them, and a limit that lets a conversation grow unclearable would work against the reason clearing exists.
- Moved the conversation's heading out of `notebookPanes` and into `Conversation`, rather than lifting the conversation's turns up into the pane: what hangs off the header writes to those turns. The cost is that the pane's `aria-labelledby` names a heading rendered by its child, and that the two panes are no longer symmetrical - `notebookPanes.test.tsx` pins the meeting point.
- The confirmation dialog is a controlled frame that is handed `confirming` and `refusal` and renders them, with the caller owning the request. Rejected a dialog that performs the removal itself: the callers phrase their own refusals, and this matches `AddSourceDialog`, where the frame is dumb and the forms inside hold their own state.
- Asking and clearing each disable the other while in flight, which the spec does not ask for. Without it an exchange lands in a conversation the reader was just told had been emptied, or a question is written down behind a clearing - and US-8.6's "the composer is ready for a fresh question" would not hold whenever a question was already out.
- `clearConversationFromBrowser` treats only `204` as cleared, not any 2xx. Its sibling checks the shape of what came back for the same reason: a gateway answering `200` in the application's place would otherwise take the conversation off the screen while the notebook still holds every word of it.
- The store's clear refuses an empty notebook id loudly. Prisma reads an absent filter value as no filter, so it would delete every message the owner has and report success.

### Unresolved
- The same absent-filter hazard exists in `updateSourceOwnedBy` and `claimFileSearchStoreForNotebook`, which got no guard. Raised in review; left because the delete is the only one whose widening cannot be undone, and rewriting five functions this ticket does not touch belongs in its own change. Worth a ticket.
- `ConversationActions` is private to `conversation.tsx`. The Design section also puts an overflow menu on each source list item, so ticket 11 will either write a second one or extract this one; this ticket's `Provides` claims only the dialog.
- The store's clear answers `boolean` where every read in the module answers `null` for "not this owner's". Raised in review as an inconsistency; kept, because this is a command rather than a read and a union would carry no more than the boolean does.
- The disabled clearing gives no reason for being disabled while an answer is on its way. The composer is disabled at the same moment for the same reason, which is the visible half of it.
