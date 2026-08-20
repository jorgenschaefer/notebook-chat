---
id: 13
status: todo
depends_on: [12]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Give a reviewer the architecture and setup documents

## Satisfies
- **US-12.1** - the deployed URL and supplied credentials complete the full journey, and the second account cannot reach the first's notebooks
- **US-12.2** - `ARCHITECTURE.md` carries the topology, the upload and chat request paths, the trust boundaries, the threat model with residual risks, and what changes at 100x load
- **US-12.3** - `README.md` carries setup, the variables, how to run the tests, which accounts exist and where their passwords came from, and the stated limitations

## Preconditions
- Every prior ticket. This one describes the system that now exists, so it must be written last or it describes an intention.

## Touches
- `README.md`, which already carries the scope, the auth and ingestion decisions, and the known limitations, and now needs the setup and test-command sections it defers. Check its claims against what was built rather than assuming they still hold - it was written before the code.
- `CLOUD_SETUP.md`, which is already written and should be referenced rather than duplicated.

## Provides
- `ARCHITECTURE.md`, the document the fourth success criterion names.

## Out of scope
- Restating the specification. `ARCHITECTURE.md` is for a reviewer who will not read `docs/notebooklm-mvp.md`; a summary of the spec is not an architecture document.
- Re-deriving the decisions already recorded in `README.md`. Link them.
- Any code change. If writing this reveals a defect, that is a finding for `/trace` or a new ticket, not a fix smuggled into a documentation ticket.

## Verification
- **The manual checks are run here and their results recorded in `ARCHITECTURE.md`.** The spec's Manual verification section names three: the 15 MB upload against the deployed application (C-8), the unauthenticated fetch of a stored Blob object (C-14), and the chat latency measurement against the 60-second `maxDuration` (C-10). Two more arrive from earlier tickets with no other home: the queue round-trip observed in the runtime logs (US-0.2, ticket 01) and the seeded accounts signing in at the deployed URL (US-0.3, ticket 03). Also confirm here that an unanswerable question is declined rather than answered from general knowledge (US-8.3), which no stubbed test can show. None of the five can run in CI, and without a named owner they go quietly unrun.
- US-12.1 is a manual walk-through of the deployed application as both seeded accounts, not an automated test. The automated half of the tenancy claim is ticket 04's cross-tenant test.
