# 1. One File Search store per notebook

Date: 2026-08-23
Status: Accepted

## Context

A notebook is the tenant boundary. A question asked in one notebook must be answered only from
that notebook's sources, and C-2 of the original design states it as a hard property: a chat
request passes exactly one store, the one belonging to the notebook named in the request.

Retrieval happens inside Gemini. The application never holds a retrieved passage before the answer
is written, so there is no point at which it could filter one out. Whatever isolation exists has to
be established by what the model is bound to before it generates, not by anything done afterwards.

That leaves two shapes:

- **One store per notebook**, bound by name on each request.
- **One store per user, or one per project**, with sources tagged by notebook and retrieval
  narrowed by a metadata filter.

The second was the cheaper-looking option, because of a widely repeated claim that a project may
hold only ten File Search stores. If that limit were real, a store per notebook would fail on the
eleventh notebook, and the design would have had to carry a filter instead.

**The limit is not real.** It was measured before the design was fixed: fifty stores were created
in one project with no refusal. Ten is the default page size of the store listing endpoint, not a
quota. Nothing about the per-notebook shape runs out.

## Decision

One File Search store per notebook.

The store is created lazily, on the first source that needs one, and its name is held on the
notebook row. A chat request binds that one name and nothing else. Deleting a notebook deletes its
store.

## Consequences

**Isolation is structural rather than enforced.** The narrowing is the binding itself, so there is
no filter to get wrong, no tag to forget on an upload, and no query that returns another notebook's
passage if a clause is dropped. This is the whole reason for the decision: a filter is a rule the
code has to apply correctly every time, and a store boundary is a rule it cannot fail to apply.

**Creation needs a concurrency answer, and it is a compare-and-swap.** Two queue deliveries for one
storeless notebook can both find the column null. Each creates a store, then claims it with a
conditional update on the notebook row; whichever claim finds the column already set deletes the
store it just made and uses the stored one. Deliberately not a lock: the alternative holds a
database connection open across a call to Gemini, which nothing else in this codebase does.

**A claim that fails on the way back leaks a store.** A claim lost in transit is indistinguishable
from one never written, and deleting then would take the store out from under a notebook that had
just started pointing at it. So the store is left standing and logged. An empty store nobody
reaches is the accepted cost of never breaking a notebook that is in use.

**Deletion is now a multi-system operation with an order that matters.** A notebook holds rows, Blob
objects and a store, and no transaction spans the three. Files go before the index: a store cannot
be deleted twice, so removing it before a file that then refuses to go would leave the notebook
naming an index that is gone and every retry failing on its first step.

**Storage is a project-wide quota, not a per-account one.** Stores accumulate per notebook across
both accounts against one project ceiling, and nothing reclaims space beyond deleting a notebook.
At two seeded accounts this is not a pressure; at real scale, per-tenant quota accounting is work
this shape creates and the filter shape would not have.

**Revisit if** the per-project store count ever does acquire a quota, or if notebooks become
numerous enough per user that lazily creating one store each is the dominant cost. Neither is true
at the scale this is built for, and the measurement above is what says the first one is not
lurking.
