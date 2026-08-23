# Ubiquitous language

The words this product is built out of. Code, tests, comments and prose use these terms and no
synonyms for them: a concept named twice is a concept a reader has to hold twice.

Where a term is also an identifier, the identifier is given, because the payoff of one name per
concept is that grepping it lights up the whole path — from the button a reader presses down to
the row that changes.

## The product

**Notebook** — the unit of work, and the tenant boundary. A notebook owns its sources, its single
conversation, and exactly one File Search store. Every read and write of anything a notebook holds
is scoped by its owner, which is why the data-access functions are named `…OwnedBy`
(`getNotebookOwnedBy`, `createSourceInNotebookOwnedBy`). A notebook that is not yours does not
exist: routes answer `404`, never `403`.

**Source** — one document a notebook can be questioned against. Either an uploaded PDF or a block
of pasted text; the two are the `kind`, `PDF` and `TEXT`. A source is created and deleted only
through its notebook, never on its own.

**Title** — the human-facing name of a source: whatever the reader typed for a pasted-text source,
the uploaded filename for a PDF. This is the name shown on the source list and on a citation.

> Do not confuse **title** with the indexed document's **display name**, which is the source's
> **id** and is shown to nobody. They are different values with confusable names, and the
> confusion breaks citations — see *Display name* below.

**Conversation** — the single ordered exchange of messages a notebook holds. One per notebook;
there are no threads. It can be emptied all at once (`clearConversationInNotebookOwnedBy`) and in
no other way.

**Message** — one turn in a conversation, authored by the user or the assistant. Append-only:
never edited, and never deleted individually. A question and its answer are written together as
one **exchange**, in one transaction, stamped with the one moment the exchange was written rather
than with the moments each turn was said — so that two questions asked at once from two tabs stay
paired instead of interleaving.

**Citation** — a reference on an assistant message pointing at a source and, for a PDF, at a page.
Always derived from the model's grounding metadata, never authored by prompt. A citation stores
the cited text copied at write time, so it stays readable after its source is deleted.

**Page number** — the page a retrieved chunk *begins* on, stored exactly as the model reported it
and never adjusted. It is a locator, not a claim about where the cited sentence sits: on interior
pages it commonly reads one page earlier than the sentence it supports. A text source never has
one.

## Ingestion

**Ingestion** — getting a source into its notebook's File Search store and making it answerable.
It runs off the request path, driven by a queue message, and ends in `READY` or `FAILED`
(`ingestSource`).

**Status** — where a source stands. The four words do not mean what they look like, and this is the
distinction most worth knowing:

| Status | What it actually means |
| --- | --- |
| `PENDING` | No delivery has been attempted yet. |
| `INDEXING` | The consumer is working — **or** it failed and the queue is waiting to try again. |
| `READY` | Indexed and answerable. |
| `FAILED` | The deliveries are spent. Terminal; the way forward is to delete and add again. |

`INDEXING` covering the waiting-to-retry case is deliberate: a source between attempts is still on
its way in, and the reader has nothing to do about it either way.

**Delivery** — one queue invocation of the consumer for one source. Deliveries are counted by the
queue, not by us, and read out of the delivery metadata; when the count reaches
`DELIVERIES_BEFORE_INGESTION_IS_ABANDONED` the message is acknowledged and the source is recorded
`FAILED`. Acknowledging is what stops redelivery — the queue has no dead-letter queue and no
attempt limit of its own.

**File Search store** — the Gemini-side index holding one notebook's embeddings. One per notebook,
created lazily on the first source that needs one, and its name is held on the notebook row. See
`docs/adr/0001-one-file-search-store-per-notebook.md`.

**Claim** — how two deliveries that both find a notebook without a store settle which store
survives. Each creates one, then claims it with a conditional update on the notebook row
(`claimFileSearchStoreForNotebook`); the loser deletes the store it just made. A compare-and-swap,
deliberately not a lock, so no database connection is held open across a call to Gemini.

**Display name** — the name a document carries inside a File Search store, which is **the source's
id**. It is the only thing a grounding chunk says about its document — there is no resource id and
no metadata to look one up by — so it is the sole join key from a citation back to a local source.
It is never shown to anyone.

**Document name** — the store-side resource name of an indexed document, recorded as
`geminiDocumentName`. It deletes a document. It does **not** resolve a citation; the display name
does.

## Access and refusal

**Owner** — the user a notebook belongs to. The only role the system authorises.

**Seeded account** — the only kind of account there is. Accounts are created by the seed script
from environment variables and by nothing else; the application has no route that makes one.

**Session** — a signed-in user's token, held in the database only as a hash and expiring seven days
after it is created. The lifetime is absolute: using a session does not extend it.

**Removal** — the one word every confirmed removal answers in, whether the thing removed is a
source, a notebook, or a conversation. `askTheServerToRemove` performs it and `useConfirmedRemoval`
drives the confirm-then-remove choreography around it. The screens still say *Delete* and *Clear*,
because that is what a reader means; `Removal` is what the code calls the outcome, so that one
answer shape crosses one seam instead of three wordings crossing four files.

**Subject** and **scope** — the two axes a rate-limit counter is keyed by. The scope is *which
limit* (chat questions, source additions, failed sign-ins by email, failed sign-ins by address);
the subject is *who or what* is being counted within it. A failed sign-in is counted against the
submitted email string whether or not an account of that name exists — a counter that existed only
for real accounts would make a refusal an account-enumeration oracle.

**Attempt** — one unit counted against a limit. An attempt is counted *before* it is judged, and
given back if it turns out not to have deserved counting, because a check made before the count
lets every request in a burst read the same pre-burst total and proceed.

## Two words we deliberately do not use

**"Document"** on its own is ambiguous — it is a Gemini-side indexed object in `lib/gemini/`, and
the reader's mental model of a source everywhere else. In code it means the Gemini object; in
anything a reader sees, say **source**.

**"Delete"** as the name of an outcome. The action is a deletion and the button says Delete; what
comes back is a `Removal`. Renaming one into the other and back again is what the shared
choreography exists to stop.
