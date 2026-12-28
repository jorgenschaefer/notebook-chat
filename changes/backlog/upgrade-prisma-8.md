---
effort: L
value: S
---

# Upgrade to Prisma 8

Held back in the dependency upgrade of 2026-12-28. The project is on
7.10.1, which has no known vulnerabilities; `prisma` is at 8.0.1.

This is not a version bump. `@prisma/client` and `@prisma/adapter-pg`
have no version 8. For PostgreSQL they are replaced by
`@prisma/orm-postgres` and further `@prisma/orm-*` packages, which must
all be upgraded together with `prisma`. It was not tried for that
reason.

From the release notes of 8.0.1:

- An application on Prisma 7 follows the
  [migration guides](https://www.prisma.io/docs/guides/upgrade-prisma-orm).
- Databases have to be signed for the new version (`prisma db sign`),
  and the migration command is now `prisma db migrate`.

What it touches here:

- About 20 files use Prisma. The client is built in
  `lib/db/prismaClient.ts`.
- `lib/notebooks/notebookStore.ts:144` and `:658` and
  `lib/users/seedUserStore.ts:26` use `$transaction`, and
  `lib/notebooks/notebookStore.ts:147` uses `$queryRaw`.
- `prisma migrate deploy` is behind `npm run migrate`, which
  `.github/workflows/deploy.yml` runs against production.
- `allowScripts` in `package.json` names Prisma's exact versions.
