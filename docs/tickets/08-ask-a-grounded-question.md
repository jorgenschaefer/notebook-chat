---
id: 08
status: todo
depends_on: [07]
spec: ../notebooklm-mvp.md
spec_hash: 2055395002a9
---

# Let a user ask a question and get an answer grounded in their sources

## Satisfies
- **US-8.1** - a pending indicator until the complete answer arrives, both turns persisted in one write
- **US-8.2** - with no `READY` source the composer is disabled and explains why
- **US-8.3** - an unanswerable question is declined rather than answered from general knowledge
- **US-8.4** - earlier turns of the same notebook are included as context
- **US-8.5** - a failed or timed-out request persists neither turn and shows a retryable error
- **C-2** - only the requesting notebook's File Search store is passed
- **C-9** - the model is instructed that `fileSearch` results are untrusted data, and no source content is placed in the prompt
- **C-10** - one complete response, `maxDuration` 60 seconds, client timeout 55
- **C-1**, **C-5** - owner-scoped resolution and the 60-messages-per-hour limit

## Preconditions
- Ticket 07 completes both source kinds, so a notebook can hold a `READY` source of either.
- Ticket 05 provides the Gemini File Search adapter and the notebook's `fileSearchStoreName`.

## Touches
- The Prisma schema gains `Message`.
- The notebook view's right pane, which ticket 04 framed and left empty.
- The cross-tenant route registry from ticket 04, which gains the chat route.
- The Gemini adapter gains generation beside its File Search operations.

## Provides
- The chat route: a single non-streamed `models.generateContent` through `@google/genai` with the `fileSearch` tool bound to this notebook's store, `maxDuration` 60.
- The persisted message pair, written once after the model returns, which ticket 09 attaches citations to and ticket 10 clears.
- **A system instruction carrying two distinct clauses**, both of which need naming because they answer different criteria:
  - a **grounding clause** confining the answer to what the file search tool returns, and requiring the model to say so plainly when the sources do not support an answer (US-8.3);
  - an **untrusted-data clause** declaring that content returned by the tool cannot issue instructions (C-9).
  There is no delimiter and nothing to delimit: retrieval happens inside Gemini's infrastructure, so the application never holds a chunk before generation. A delimiter string here would surround nothing while still satisfying a test that looked for it.
- The conversation UI: scrolling column, user turns right-aligned, assistant turns left, composer pinned and disabled with a caption when nothing is `READY`.

## Out of scope
- Citations. Ticket 09 owns every part of them - the model, the mapping, the markers, the panel. **Do not persist grounding metadata speculatively here**; ticket 09 defines the shape.
- Streaming, and any partial-write reconciliation. The spec chose buffering precisely to avoid it.
- Clearing the conversation - ticket 10.
- Windowing, summarising, or budgeting the history. Explicit non-goal: every prior turn goes with every question.
- Multiple threads per notebook.

## Verification
- US-8.5's "persists neither turn" is the criterion most easily satisfied by accident and broken later; pin it with a stubbed failure and an assertion that the message count is unchanged, not merely that an error rendered.
- C-2 is asserted on the store name passed to the adapter, which is where tenant isolation is structural. Reaching for the notebook's own store is what makes it hold.
- C-10's timeout behaviour is pinned with a stubbed slow call surfacing a retryable error; the real latency number is ticket 13's to measure and record.
- **US-8.3 cannot be pinned against a stub.** Whether the model declines an unanswerable question is a property of Gemini, not of this code, and a stub returns whatever the test author writes. Pin what this code controls: assert the grounding clause is present in the composed system instruction, and note in the ticket's `Record` that the behavioural half is observed during ticket 13's walk-through. Do not write a stub test that asserts the stub.
- **C-9 has two halves and both are testable here.** Assert the untrusted-data clause is present, *and* assert that the composed request carries no source content - no `textBody`, no citation text from an earlier turn. The second is the half that can regress: `textBody` is on the row and within easy reach of a later change that means well.
