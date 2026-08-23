---
id: 02
status: done
depends_on: [01]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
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

## Record
**Commit:** `65ebaea`.

**Decisions**
- The seed script needs `tsx`, added as a devDependency, and `CLOUD_SETUP.md`'s documented
  command gains `--import tsx`. Node 24 runs TypeScript directly but does not read
  `tsconfig.json` `paths`, and the script reaches the Prisma client through the `@/` alias.
  Rejected rewriting the chain with relative `.ts` imports, which would need
  `allowImportingTsExtensions` and a second import style through code the application also
  loads - `CLOUD_SETUP.md:253`.
- Argon2 parameters are the library's defaults rather than restated numbers, so tuning stays
  with the library; the digest's `$argon2id$` prefix is asserted instead, which is what
  actually has to hold - `lib/auth/passwordHash.ts:3`.
- The spec is silent on whitespace in the environment values. The email is trimmed, because a
  pasted value carrying a newline would seed a second unreachable account; the password is
  not, because that character may be one the operator chose. Both halves are pinned -
  `lib/users/seedCredentials.ts:30`.
- Nothing says what to do if both variables name one email, which would upsert one account
  where two are wanted. Chose to refuse before writing rather than seed one account quietly -
  `lib/users/seedCredentials.ts:17`.
- An account the database holds and the environment no longer names - the residue of a
  mistyped email - is named on stderr and left alone. Rejected deleting it, which would take a
  user's notebooks with it on a typo, and rejected exiting non-zero, which is unusable in this
  project's test database: CI branches it from production with its rows, so unnamed accounts
  are always present there - `lib/users/seedUsers.ts:19`.
- `Session` carries `id`, `userId` and `createdAt` and nothing else. Ticket 03 adds the token
  hash and expiry its mechanism needs - `prisma/schema.prisma:18`.

**Unresolved**
- **Emails are stored exactly as set, not lower-cased.** Both reviews raised it. No cited
  criterion breaks - two case-differing emails still produce two accounts - and lower-casing
  would silently rewrite the operator's declared email while settling, from the seed, a
  question sign-in owns. Ticket 03 decides whether the submitted email is matched
  case-insensitively; if it does, it also has to normalise what it looks up, because the
  duplicate-email guard here is case-sensitive too.
- **"Exactly two accounts exist" is enforced only over the accounts the seed creates.** The
  first review's counterexample is real: change `SEED_USER_A_EMAIL` and the account under the
  old email survives, sign-in-able, and three accounts exist. Both ways of enforcing the
  invariant are worse than the warning that was built - see the decision above.
- **The argon2 cost parameters are not pinned by a test.** Lowering `memoryCost` would pass;
  that is the deliberate consequence of leaving the parameters to the library, and C-11 names
  only argon2id and per-password salts.
- **`npx prisma db seed` is not wired up.** `prisma.config.ts` declares no seed command, so a
  reader reaching for the conventional command gets an error rather than a run. Wiring it
  would also hand `prisma migrate reset` a seed to run automatically, which this project
  keeps deliberately manual; the documented command is in `CLOUD_SETUP.md`.
