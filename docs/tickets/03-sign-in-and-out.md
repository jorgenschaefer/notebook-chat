---
id: 03
status: todo
depends_on: [02]
spec: ../notebooklm-mvp.md
spec_hash: b665244b43e4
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
