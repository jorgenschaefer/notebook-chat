---
id: 10
status: todo
depends_on: [09]
spec: ../notebooklm-mvp.md
spec_hash: 2925f3917363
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
