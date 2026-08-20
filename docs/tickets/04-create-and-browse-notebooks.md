---
id: 04
status: todo
depends_on: [03]
spec: ../notebooklm-mvp.md
spec_hash: 485859677578
---

# Let a user create and browse their notebooks

## Satisfies
- **US-3.1** - a non-empty title of at most 120 characters creates a notebook owned by me
- **US-3.2** - a blank title is blocked with a validation error
- **US-3.3** - a notebook with no sources holds `fileSearchStoreName` null and creates no Gemini store
- **US-4.2** - an empty state that explains notebooks and offers to create one
- **C-1** - owner-scoped resolution, `404` never `403`

## Preconditions
- Ticket 03 provides the authenticated-request helper and the `Origin` check.

## Touches
- The Prisma schema gains `Notebook`.

## Provides
- **The owner-scoped data-access module: the only place a notebook-owned record is queried, and every entry point requires an owner id.** Tickets 05 through 12 must add their queries here rather than building Prisma calls in route handlers - C-1 holds only because there is one place to forget it.
- The application shell: top bar with product name, current notebook title, and account menu.
- The notebook list and its empty state, and the create flow, replacing ticket 03's placeholder `/notebooks` page. The list is the surface ticket 05 extends with a source count.
- **The notebook detail page US-3.1 lands on**: the two-pane frame the Design section describes, sources left and conversation right, stacking below `md`. Both panes are empty here - ticket 05 fills the left, ticket 08 the right. Pages are outside both tenancy tests, which enumerate route handlers, so this ticket pins the page's own cross-tenant case directly: user A opening user B's notebook id gets `404`.
- **A cross-tenant test driven by an explicit route registry**: each owned route is listed with the method and fixture needed to call it, and the test drives every entry as user A against user B's ids expecting `404`. A route handler on disk that is neither in the registry nor in the **non-owned set** fails the test, which is what forces later tickets to extend it rather than quietly leaving C-1 covering only these two routes. Tickets 05 through 12 each add their own routes to it.
- **A collection-route set** for authenticated handlers that address no owned record - `POST /api/notebooks` is the first - which the test drives as user A and asserts never returns another user's data, rather than driving them against a B-owned id there is none of.
- **The non-owned set**, which mirrors ticket 03's exemptions because the same handlers are not owner-scoped: queue consumers derived from `vercel.json`, plus a named constant holding the sign-in route, the sign-out route, and ticket 01's temporary `app/api/smoke/publish/route.ts`. Ticket 05 removes the smoke entry when it deletes the route.

## Out of scope
- Sources, chat, and any Gemini call. US-3.3 is satisfied by *not* creating a store, so no File Search code belongs here at all.
- Notebook deletion - ticket 12 - and renaming, which is a non-goal.
- **US-4.1's source count.** Do not render it: there is no `Source` model until ticket 05, so there is nothing to count, and inventing a denormalised counter column to show a zero would be building the wrong thing. Newest-first ordering may be built here as a plain `orderBy`, but do not pin it with a test - ticket 05 claims the criterion once both halves are real.
- Anything inside the notebook detail page's two panes. The frame is this ticket's; the contents belong to 05 and 08.

## Verification
- C-1's `404`-never-`403` distinction is the point of the test, so assert the status code specifically. A test that only asserts "not 200" passes on a `403` and misses the disclosure.
