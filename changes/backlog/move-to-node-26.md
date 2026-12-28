---
effort: S
value: S
---

# Move the project to Node 26

Node 26 is the current LTS. The project runs on Node 24, which is still
supported. Vercel supports 26 and uses it by default for new projects
([Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions),
as of 2026-10-29). That page also describes a changed behavior of
`fetch` on Node 26, which has not been looked at yet.

These places name the version and have to move together:

- `engines.node` in `package.json` (`24.x`), which also decides the
  version Vercel uses
- `@types/node` in `package.json` (`^24`)
- `node-version` in `.github/workflows/deploy.yml:50`
- "You need Node 24" in `README.md:72`

There is no `.nvmrc`, so a machine whose default is another version does
not switch by itself.
