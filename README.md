# Notebook Chat

A small clone of Google's NotebookLM. You create a notebook, add PDFs and pasted text, and ask
questions. The answers come only from your sources, and each one has citations. A click on a
citation shows the exact passage, and the page for PDFs.

![A notebook with two sources and an answer with three citations](docs/screenshot.png)

*The screenshot shows demo data.*

Built with Next.js 16, TypeScript, Prisma, Postgres (Neon), the Gemini File Search API, and Vercel
Blob and Queues.

## What is interesting here

- **Each notebook has its own search index.** One user's question cannot reach another user's
  documents, because the index it searches holds only that one notebook. See
  [ADR 0001](docs/adr/0001-one-file-search-store-per-notebook.md).
- **PDFs never pass through the server on upload.** The browser gets a token that allows one file,
  at one path, up to 20 MB, and uploads directly to private storage.
- **Indexing runs in a queue.** Messages can arrive twice, so the worker can handle the same
  message again without adding a second copy.
- **Sessions can be revoked.** The database stores only a hash of each session token, and signing
  out deletes it. See [why this does not use Auth.js](docs/DECISIONS.md#authentication-is-hand-rolled-not-authjs).
- **Tests check the security rules.** They find every API route on disk and check that it refuses
  strangers, try each notebook route as the wrong user, and search the built browser code for
  secrets.

## Running it

You need Node 24, Docker, and accounts at Google AI Studio and Vercel (for Blob and Queues).
[CLOUD_SETUP.md](CLOUD_SETUP.md) explains how to create them and lists every environment variable.

```bash
npm install
vercel link && vercel env pull       # access to Blob and Queues
# write .env by hand, see CLOUD_SETUP.md
node --env-file=.env node_modules/.bin/prisma migrate deploy
node --env-file=.env --import tsx prisma/seed.ts   # creates the two accounts
vercel dev
```

There is no sign-up. The seed script creates two accounts from the `SEED_USER_*` variables, so you
can check that one account cannot see the other's notebooks.

## Tests

The tests need a Postgres database, but no cloud accounts:

```bash
docker run -d --name notebook-chat-test -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=notebook_chat_test -p 5432:5432 postgres:18
export DATABASE_URL='postgresql://postgres:postgres@localhost:5432/notebook_chat_test'
export DIRECT_DATABASE_URL="$DATABASE_URL"
npm run migrate && npm run build && npm run check
```

`npm run check` runs the type check, the linter and all tests. Three tests are skipped here because
they need the output of the deployment workflow. For the unit tests alone, any value of
`DATABASE_URL` works: `DATABASE_URL=postgresql://unused npm run test:unit`.

## Limits

This is a demo, not a product. The main gaps:

- There are only two accounts, with no sign-up and no password reset.
- Answers are not streamed. You wait for the complete answer.
- The whole conversation is sent with every question, so long conversations get slow and expensive.
- There is no limit on the total Gemini cost, only limits per user.
- A malicious document can still influence an answer. The citations let you check it.

[docs/DECISIONS.md](docs/DECISIONS.md) has the full list with reasons.

## More documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): how a request travels through the system, the threat model,
  and what would break first under load
- [docs/DECISIONS.md](docs/DECISIONS.md): design decisions and known limitations
- [CLOUD_SETUP.md](CLOUD_SETUP.md): accounts, keys and deployment
- [UBIQUITOUS_LANGUAGE.md](UBIQUITOUS_LANGUAGE.md): the terms the code uses

The project was built with [Claude Code](https://claude.com/claude-code).

## License

[MIT](LICENSE)
