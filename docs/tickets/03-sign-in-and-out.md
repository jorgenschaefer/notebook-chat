---
id: 03
status: done
depends_on: [02]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Let a user sign in and out

## Satisfies
- **US-2.1** - valid credentials set a session cookie and land on the notebook list
- **US-2.2** - unknown email and wrong password are refused identically
- **US-2.3** - sign-out deletes the row, clears the cookie, and a replayed token is refused everywhere
- **US-1.5** - no route creates an account
- **US-0.3** - the seed run by hand against production lets both accounts sign in at the deployed URL
- **C-3** - unauthenticated requests get `401` without disclosing existence
- **C-5** - the failed sign-in limits, keyed by submitted email and by client address (the counter mechanism; later tickets apply it to their own routes)
- **C-11** - the cookie attributes and the hashed session token
- **C-13** - 7-day absolute expiry, revocation, and the `Origin` check on mutating requests

## Preconditions
- Ticket 02 provides `User`, `Session`, and the argon2id module.

## Touches
- The `Session` model, which gains whatever expiry and token-hash columns the mechanism needs.

## Provides
- Session issue, verify, and revoke, with the token held in the database only as a SHA-256 hash.
- **A signed-in landing route at `/notebooks`**, which US-2.1 requires somewhere to land. It renders an authenticated empty page; ticket 04 fills it with the real list and names it in `Touches`.
- **The authenticated-request helper every later route and server component uses to obtain the current user's id.** This is the single chokepoint C-1 depends on, so later tickets must reach for it rather than reading the cookie themselves.
- The `Origin` check applied to mutating requests before any handler runs.
- The client address used by C-5's per-address limit, taken from the leftmost entry of `x-forwarded-for` as Vercel sets it. Do not trust a client-supplied `x-real-ip` or a `x-forwarded-for` the platform did not write.
- **A rate-limit counter keyed by scope, subject, and window**, where the subject is a string. Tickets 05, 07 and 08 apply it to their own routes; only the sign-in limits are configured here.
- **Every mutation and every client-initiated read in this application is a route handler under `app/api/**`. No Server Actions.** The conventions permit a Server Action to serve as both API function and controller, and here that would be wrong: both tenancy tests - this ticket's route-table test and ticket 04's cross-tenant registry - work by enumerating route handlers on disk, and a Server Action is not one. Building a mutation as a Server Action silently removes it from the surface C-1 and C-3 are verified over. Later tickets follow this without restating it.
- A route-table test that **enumerates route handlers under `app/api/**` from the filesystem** rather than listing them, so C-3 and US-1.5 keep holding as later tickets add routes without anyone remembering to extend the test. Its exemptions are three, and no more:
  - **Queue consumers**, derived from `vercel.json`'s `experimentalTriggers` rather than hardcoded, so the exemption follows the consumer as tickets 05 and 07 evolve it. C-3 excludes them because a `queue/v2beta` function has no public URL at all.
  - **The sign-in and sign-out routes**, as a named constant with a comment saying that adding to it is a security decision. `/` needs no entry: it is a page, not a route handler, and the enumeration covers handlers only. Pages that require a session redirect to sign-in rather than answering `401`, which is why they are outside this test.
  - **`app/api/smoke/publish/route.ts`** from ticket 01, which is unauthenticated and temporary. Ticket 05 deletes the route and this exemption together.

## Out of scope
- Notebook routes and the owner-scoped data-access module - ticket 04.
- The source-addition and chat rate limits. The counter is built here; each limit is configured by the ticket that owns the route it guards.
- Password reset, email verification, sign-up, and "remember me". All are non-goals.
- Rolling or refreshed sessions. C-13 says the lifetime is absolute and not extended by use.

## Verification
- US-2.2's two cases must be asserted as *identical* responses - same status, same body, same timing class - not merely as two failures. The counter must also behave identically for an email with no account, or the `429` becomes the enumeration oracle C-5 exists to close.
- US-0.3 is discharged manually against the deployed URL and recorded; the automated part is that the seed script produces accounts that this ticket's sign-in accepts.

## Record
**Commit:** `0f6f46c`.

**US-0.3's manual half is not discharged.** The automated half is: the seed script runs as a
child process in `tests/integration/signInAndOut.test.ts` and both accounts it creates are then
signed in through this ticket's route. The manual half needs the deployed URL, and this branch
has not been deployed - CI deploys from `main` only. `CLOUD_SETUP.md`'s seed step now ends with
the check to run: open the deployed URL, sign in as each account, sign out again.

**Decisions**
- Sessions are read through two entry points, not one: `getCurrentUserId()` for server
  components and `getCurrentUserIdForRequest(request)` for route handlers. `cookies()` from
  `next/headers` throws outside a request scope, so a handler that used it could not be invoked
  by the route-table test that C-3 rests on. Both resolve the token the same way -
  `lib/auth/currentUser.ts:11`.
- The submitted email is matched exactly as stored, not case-insensitively. Ticket 02 left this
  question here. Case-insensitive matching was built first and reverted: Prisma's `mode:
  'insensitive'` compiles to `ILIKE`, which made the submitted address a *pattern* - `%@…` with
  a correct password signed in, and every distinct pattern opened its own rate-limit counter. An
  address stored in one case and matched in another has to be normalised where it is written,
  which is the seed script's business and not sign-in's - `lib/users/userStore.ts:9`.
- A rate-limited attempt is counted before it is judged, and given back when the sign-in
  succeeds. The spec is silent on ordering; checking first was built first and let thirty
  parallel guesses through, since they all read the same pre-burst count -
  `lib/rateLimit/rateLimit.ts:19`.
- Windows are fixed and aligned to the epoch rather than sliding, so concurrent attempts agree
  on which row to count against without reading anything first. The cost is that a subject may
  spend its allowance at the end of one window and as much again at the start of the next -
  `lib/rateLimit/rateLimit.ts:53`.
- A request whose `x-forwarded-for` is not an IP address is counted as `unknown` rather than
  under whatever it carried. The spec says only that the address comes from that header; an
  oversized one reached a database key and answered 500 - `lib/http/clientAddress.ts:17`.
- The cookie is named `session`, not `__Host-session`. C-11 names `HttpOnly`, `Secure` and
  `SameSite=Lax`, and the prefix would add a constraint no criterion asks for -
  `lib/auth/sessionCookie.ts:5`.
- A refused sign-in answers `401` and a malformed one `400`; the spec names neither. `401` is
  what C-3 gives an unauthenticated caller, and a malformed body says nothing about any account
  - `app/api/auth/sign-in/route.ts:26`.
- Nothing resets a subject's failed-attempt count except the window ending, or a sign-in that
  succeeds. Rejected clearing the address count on success, which would let anyone holding one
  valid account clear the address they are guessing from - `lib/auth/signIn.ts:78`.
- The landing page gained a link to sign-in. It is not in `Touches`; without it the public URL
  has no door - `app/page.tsx:14`.
- Client components hold no logic beyond rendering: the `fetch` sits in its own module either
  side, so both are testable in Node. `jsdom` and `@testing-library/react` were added to pin
  what the components do with the outcome - `app/sign-in/signInFromBrowser.ts:1`.
- The integration project runs its files one at a time. They share one database, and two files
  seeding accounts at once read each other's rows as their own - `vitest.config.ts:24`.
- Account writes moved from `lib/users/userStore.ts` to `lib/users/seedUserStore.ts`. US-1.5 is
  then a property of the import graph rather than of a grep: nothing reachable from `app/`
  contains a way to create an account - `lib/users/seedUserStore.ts:1`.
- The migration deletes the session rows that existed before it. They carry no token hash, so
  nothing can ever present one, and the new columns are `NOT NULL` -
  `prisma/migrations/0002_session_token_and_rate_limit_counter/migration.sql:3`.

**Unresolved**
- **The `Origin` check compares against the host the request itself forwarded.** A caller that
  can set `x-forwarded-host` nominates the origin it is then compared against. Not reachable
  from a browser - the header is not CORS-safelisted, and no route answers `OPTIONS` - and the
  alternative, pinning the origin to an environment variable, would refuse every preview
  deployment. Raised by the code review and left as recorded residual risk.
- **The leftmost `x-forwarded-for` entry is trusted as Vercel's.** If the platform ever appended
  to a client-supplied header rather than writing its own, the per-address half of C-5 would
  count whatever an attacker wrote. The ticket specifies this header and this entry; no test can
  tell the two worlds apart, so it is verified by the platform's behaviour and nothing else.
- **A rate-limited request still costs two counter writes before it is refused.** The counting
  *is* the limit, so C-5's "no downstream work" holds, but the refusal path amplifies load
  rather than shedding it. Short-circuiting it needs a read the burst-safety argument above
  rules out.
- **Nothing reaps expired sessions or closed counter windows.** Both tables only grow. Out of
  this ticket's scope and small at two accounts, but it belongs in `ARCHITECTURE.md`'s residual
  risks when ticket 13 writes them.
- **The last round of fixes was not reviewed again.** The second code review found two blockers
  in the first round's fixes - the `ILIKE` matching above, and seed emails differing only by
  case collapsing into one account - and both were fixed after it, along with an untested
  counter floor and a forgive that recomputed its window. The review budget was spent, so those
  fixes carry their own tests and a run against the real application, but no third reader.
- **`getCurrentUserIdForRequest` has no production caller yet.** The ticket names it as what
  later routes must use, and it is exercised by tests, but the first route handler to go through
  it arrives with ticket 04.
