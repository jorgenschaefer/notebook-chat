---
effort: S
value: S
---

# Upgrade to TypeScript 7

Held back in the dependency upgrade of 2026-12-28. The project is on
6.0.3; the latest is 7.1.2.

It has to wait for other packages. `typescript-eslint` 8.79.0 and
`eslint-config-next` 16.5.3 both allow only TypeScript `<6.1.0`. The
comment in `eslint.config.mjs` says that `typescript-eslint` refuses to
load with the native compiler of version 7. The upgrade was not tried
again.

It can go ahead once both allow TypeScript 7. To check:
`npm view typescript-eslint peerDependencies`.

Update the comment in `eslint.config.mjs` with the upgrade.
