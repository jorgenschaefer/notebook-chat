---
id: 02
status: todo
depends_on: [01]
spec: ../notebooklm-mvp.md
spec_hash: 485859677578
---

# Seed exactly two accounts from the environment

## Satisfies
- **US-1.1** - two accounts, passwords stored only as argon2id hashes
- **US-1.2** - re-running resets passwords, deletes the sessions of any account whose password changed, creates no third account
- **US-1.3** - a password under 12 characters or absent exits non-zero and creates nothing
- **US-1.4** - no reversible representation of any password is held
- **C-11** - argon2id with per-password salts (the hashing half; ticket 03 owns the cookie and session-token half)

## Preconditions
- Ticket 01 provides Prisma against Neon and the test harness.

## Touches
- The Prisma schema, which so far has no models.

## Provides
- `User` and `Session` models. `Session` is defined here rather than in ticket 03 because US-1.2 deletes session rows, and a script cannot delete a table that does not exist.
- A password hashing module over `@node-rs/argon2` - hash and verify - that ticket 03 verifies against at sign-in.
- `prisma/seed.ts`, upserting by email, idempotent across runs, refusing weak or absent passwords before it writes anything. It decides whether a password *changed* by verifying the new plaintext against the stored hash - argon2id is salted, so re-hashing the same password yields a different digest and comparing digests would report every run as a change and sign everyone out every deploy.

## Out of scope
- Sign-in, sessions as a working mechanism, cookies. Ticket 03 owns them; this ticket only defines the row `Session` occupies.
- Any HTTP route. The seed is a script run by hand.
- A third account, an admin flag, or a role column. The spec authorises exactly one role.

## Verification
- US-1.4 is a property, not an action: pin it by asserting the stored value is an argon2id digest and that no column holds the plaintext, rather than by trying to prove a negative over the whole schema.
