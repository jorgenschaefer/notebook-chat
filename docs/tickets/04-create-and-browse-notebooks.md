---
id: 04
status: done
depends_on: [03]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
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

## Record
**Commit:** 776288f
**Decisions:**
- Creation is a route handler the browser posts to rather than a Server Action. Rejected the Server Action, which the conventions otherwise prefer in Next.js, because C-1 and C-3 are both verified by tests that enumerate `app/api/**/route.ts`, and a Server Action sits outside that enumeration - `app/api/notebooks/route.ts:6`.
- No server business-logic module between the route and the store: the domain rule lives in `readNotebookTitle` and what remains is one owner-scoped write, so a wrapper would relay its argument and re-wrap its outcome. Rejected as a seam that spares the caller nothing - `app/api/notebooks/route.ts:22`.
- The spec's Design calls for an account menu; with sign-out its only item it is rendered as a labelled account area holding that control. Rejected a dropdown, which would put an extra click in front of a single action - `app/notebooks/appShell.tsx:31`.
- The domain `Notebook` carries no `ownerId`: every read is already filtered by owner, so returning it hands the caller back what the caller supplied, and a field nobody outside needs is one that can be rendered by accident - `lib/notebooks/notebookStore.ts:19`.
- The spec says a title is "at most 120 characters" without saying what counts. Chose code points and a trim before measuring, so a title of emoji is not refused at sixty and trailing blanks do not consume the limit - `lib/notebooks/notebookTitle.ts:41`.
- The spec sets no rule on what a title may contain. Chose to refuse control characters, line separators and bidirectional overrides rather than strip them, so that what is stored is what was submitted and the reader is told rather than quietly corrected - `lib/notebooks/notebookTitle.ts:12`.
- The create form appears once: inside the empty-state card when the list is empty, in the header otherwise. Rejected a form in both places, which would be two create surfaces on the same page - `app/notebooks/page.tsx:15`.
- Newest-first is a plain `orderBy` and, as the ticket directs, is not pinned by a test - `lib/notebooks/notebookStore.ts:38`.

**Unresolved:**
- Review flagged that a `401` from a session that expired while the create form was open renders as an inline field error with no way forward. Left as-is: no criterion covers mid-form expiry, reloading the page redirects to sign-in, and a 401-specific outcome is a shape tickets 05 and 08 would inherit from a decision better made once there are several authenticated forms.
- Review flagged that the two-pane test asserts Tailwind class strings (`md:grid-cols-3`, `md:col-span-1`, `md:col-span-2`), which a restyle that preserves the layout would break. Left as-is: a media query has no effect in a test renderer, and the ticket makes the frame's shape something 05 and 08 build into. The document-order assertion beside it is the durable half.
- Review flagged that the store's entry points take positional strings, so a transposed `(ownerId, notebookId)` type-checks. Left as-is: every entry point is owner-first, and a transposition would find nothing for anybody, which the cross-tenant test's positive control catches.
- Review flagged that `ROUTES_THAT_OWN_NOTHING` is today identical to ticket 03's `ROUTES_THAT_ANSWER_WITHOUT_A_SESSION`. Kept separate as the ticket directs: one names routes with no session to scope by, the other routes with no owner to scope to, and they coincide only for as long as the smoke route lives.
- Review flagged that the 120-character rule has no database constraint behind it. Left as-is: the spec states the number as an application rule, and a column width would be a second place for it to be changed.
