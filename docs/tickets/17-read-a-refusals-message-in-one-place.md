---
id: 17
status: done
depends_on: []
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Six modules each carry their own copy of how a refusal's message is read

## Satisfies
Finding from `/critique`, 2026-08-21:

> **Should-fix — the rule for reading a reader-facing message out of a refusal is written out six
> times.**
>
> `app/notebooks/askTheServerToRemove.ts:59`,
> `app/notebooks/[notebookId]/addedSource.ts:40`,
> `app/notebooks/[notebookId]/askQuestionFromBrowser.ts:60`,
> `app/notebooks/[notebookId]/clearConversationFromBrowser.ts:49`,
> `app/notebooks/createNotebookFromBrowser.ts:37` and
> `app/sign-in/signInFromBrowser.ts:37-41` each hold their own copy of the same two-part rule:
> parse the body defensively, then take `message` if it is a string and fall back to this
> caller's own wording if it is not.
>
> The comment explaining it — "A refusal this application composed carries words meant for a
> reader; anything else - a gateway that answered instead, a body that is not ours - carries
> none, and telling the reader to try again beats showing them the wreckage" — is copied into all
> six with only the last clause varying.
>
> This is one piece of knowledge in six places: the shape of the envelope this application's
> refusals travel in, and what to do when what came back is not one. They change for the same
> reason — change the envelope and all six are wrong at once. `coding-conventions` § *Simple
> design*: "Two copies that will change for the same reason belong in one place."
>
> The two halves are not equally shared and the extraction has to respect that. Three of the six
> read the parsed body for a success field *and* a message and so must keep reading it once
> (`addedSource` for `sourceId`, `askQuestionFromBrowser` for `turns`,
> `createNotebookFromBrowser` for `notebookId`); the other three want only the message. A helper
> that takes an already-parsed body and a fallback serves all six, where one that takes a
> `Response` and reads it would serve only three.

**The behaviour already works.** There is nothing new to build and no wording to change. Each
caller keeps its own fallback sentence: those are deliberately worded apart from anything the
server composes, and that independence is the point of them rather than an accident.

Contract: the finding is resolved and every existing test still passes.

## Preconditions
- Every browser-side caller named above exists and is under test. `readAddedSource` and
  `askTheServerToRemove` are already the shared readings for their own protocols; this is the
  one primitive underneath them that was left copied.

## Touches
- The six modules named above, which keep their present behaviour and their present wording.

## Provides
- One place that knows how a refusal this application composed carries its message, which any
  later browser-side call uses rather than copies.

## Out of scope
- Changing any fallback sentence, any status handling, or what any caller does with the message.
- Unifying the callers themselves: `askTheServerToRemove` and `readAddedSource` are two distinct
  protocols and stay distinct. Only the innermost reading is shared.
- The confirm-and-remove choreography three of these files also duplicate - that is ticket 16.

## Verification
- The existing tests over all six callers pass unchanged. They already pin what each does with a
  refusal that carries a message and one that does not.

## Record
**Commit:** eac3a04

**Decisions:**
- The extraction is two functions, not one: `readAnswerBody` opens the envelope and
  `refusalMessage` takes the words out of it - `lib/http/answerBody.ts:16,29`. The finding named
  only the message half, but the parsing half was copied just as widely, and splitting them is
  what lets the three callers that also read a success field open the body once.
- `readAnswerBody` lives in `lib/http/`, beside `clientAddress` - the existing home for what the
  application knows about HTTP rather than about notebooks. The six callers' nearest common
  ancestor is `app/`, whose root is for routes and layout.
- JSON that is a list or a bare word now reads as nothing to read, where the six copies cast it
  to an object - `lib/http/answerBody.ts:18-20`. Rejected keeping the cast verbatim: no caller
  can tell the difference, and a shared reading whose type promises fields should not hand back
  a value that has none. This came out of the code review.
- `getSourceTextFromBrowser` and `getSourcesInNotebookFromBrowser` are converted as well, though
  the ticket named six files. Both held the parsing half verbatim without reading a message, so
  leaving them would have left the envelope known in three places rather than one. This came out
  of the code review.

**Unresolved:**
- The ticket shipped without a quality review. Only the code review was run, once, by
  instruction - a deliberate trade against a deadline. What that review would have checked, that
  each of the six callers still satisfies the finding, is instead covered by the existing tests
  over all of them, which pass unchanged, and by the code review's own mutation testing: making
  `refusalMessage` always return the fallback turns ten tests red, one per caller.
- `README.md:73` still says the unit layer runs 613 tests; it now runs 636. The count was already
  stale before this ticket, and ticket 18 owns it.
