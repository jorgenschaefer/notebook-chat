---
effort: S
value: S
---

# Upgrade to ESLint 10

Held back in the dependency upgrade of 2026-12-28. The project is on
9.39.5; the latest is 10.17.0. npm now reports ESLint 9 as no longer
supported.

It has to wait for another package. `eslint-config-next` 16.5.3 brings
`eslint-plugin-react` 7.37.5, whose peer range ends at ESLint `^9.7`.
The comment in `eslint.config.mjs` says that the plugin crashes on
ESLint 10. The upgrade was not tried again.

It can go ahead once `eslint-config-next` brings a version of the plugin
that allows ESLint 10. To check:
`npm view eslint-plugin-react peerDependencies`.

Update the comment in `eslint.config.mjs` with the upgrade. The
migration notes are at
<https://eslint.org/docs/latest/use/migrate-to-10.0.0>.
