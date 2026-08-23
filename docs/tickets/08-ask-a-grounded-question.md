---
id: 08
status: done
depends_on: [07]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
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

## Record
**Commit:** 9cc2392

**Decisions:**
- A question is capped at 2,000 characters and refused when it carries a NUL byte; the spec set no bound and the ceiling is invented here - long enough for a question quoting the passage it is about, short enough that the question is never why a conversation stops fitting in one call - `lib/chat/askedQuestion.ts:7`.
- Both turns of an exchange are stamped with the one moment it was written rather than with the moments they were said, and the conversation is ordered by that moment and then by author. Rejected stamping each turn as it happened: two questions asked at once from two tabs are answered seconds apart, so the pairs would interleave into two questions followed by two answers - `lib/notebooks/notebookStore.ts:432`.
- An attempt against the hourly allowance is given back when nothing left this application (an unknown notebook, a notebook with nothing indexed) and kept when the model was reached and failed. The spec is silent; a call that was made was paid for whether or not an answer came back - `lib/chat/answerQuestionAboutNotebook.ts:78`.
- A notebook with nothing ready to answer from is refused `409`, following the structural refusal a full notebook already gets, and a model that did not answer is `503`. The spec names neither status - `app/api/notebooks/[notebookId]/chat/route.ts:60`.
- Three deadlines rather than the two the spec names: the model call is abandoned at 50 seconds, inside the composer's 55 and the route's 60. Without it a generation finishing at 57 seconds would write an exchange into a conversation whose owner had already been told the answer never arrived - `lib/gemini/groundedAnswer.ts:18`.
- The answer text is taken from the SDK's own accessor, which concatenates the parts carrying text and leaves out the model's thinking. Rejected assembling it here, which would be a second implementation of the same rule - `lib/gemini/groundedAnswer.ts:56`.
- The source-list watch moved out of `SourceList` into a shared `NotebookPanes`, so the composer opens the moment a source becomes ready rather than at the next page load. Rejected a second watch inside the conversation pane, which would double the polling, and a refresh triggered from the list, which would make the source pane responsible for the other one - `app/notebooks/[notebookId]/notebookPanes.tsx:26`.
- The rule that a Postgres text column cannot hold a NUL byte was lifted out of the pasted-source validator into `lib/text/storableText.ts`, rather than copied a second time for questions - `lib/text/storableText.ts:16`.
- The conversation pane does not reconcile a later server render: what the server rendered is where it starts, and an exchange added there stays. Nothing else writes to a notebook's conversation yet, and a render answered from before the last exchange landed would take it off the screen. Ticket 10 clears a conversation and will have to decide how that reaches this pane - `app/notebooks/[notebookId]/conversation.tsx:24`.

**Observed elsewhere:**
- US-8.3's behavioural half - that the model declines a question the sources cannot answer rather than answering from general knowledge - is a property of Gemini and not of this code, so only the presence of the grounding clause in the composed system instruction is asserted here. The behaviour itself is observed during ticket 13's walk-through against the deployed application.

**Unresolved:**
- The order of a pair within its shared moment rests on `USER` being declared ahead of `ASSISTANT` in the schema's enum, since a Postgres enum sorts as it was declared. A review asked for an explicit per-exchange ordinal instead; left as it is, because the coupling is stated in both the schema and the query and pinned by a test, and a column carrying a number that is always nought or one is more machinery than the case has earned.
- No test stubs a failure between the two writes of the pair, so removing the transaction around them would not turn the suite red. Reaching inside a Prisma interactive transaction to fail its second statement is a fixture the rest of the suite has no use for; the atomicity is stated where the transaction is opened.
- A missing `GEMINI_CHAT_MODEL` reaches a reader as "the answer did not arrive" and still spends an attempt against their hourly allowance. Left as it is: the deployment is broken for everyone in that state, and telling a configuration error apart from a model that failed would mean a second error type crossing the adapter boundary for a case an operator sees in the log immediately.
