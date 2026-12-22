# Notebook Chat

**Ask questions about your own documents, and check every citation yourself.**

A small clone of Google's NotebookLM. You create a notebook, add PDFs and pasted text, and ask
questions. The AI is told to answer only from your sources. A click on a citation shows the passage
that was found, and the page for PDFs.

![A notebook with two sources and an answer with three citations](docs/screenshot.png)

*The screenshot shows demo data.*

A language model can be wrong and still sound sure. This project is about the product around the
model: how a reader can check an answer, and what happens when the model fails.

## How the AI part works

1. Each notebook has its own search index in the Gemini File Search API.
2. A question goes to Gemini together with the conversation so far. Gemini may search only the index
   of this one notebook.
3. Gemini returns the answer, and data about which passages support which part of it.
4. The app matches each passage to a source in the notebook, and saves the question, the answer and
   the citations together.

## AI product decisions

- **Citations come from the search data, not from the model's text.** If the model writes "[1]" or
  makes up a source in its answer, that stays plain text and does not become a citation. A passage
  that does not belong to a source in this notebook is dropped.
- **The AI may say that it does not know.** It is told to say so when the sources do not answer the
  question. In a manual check it did, even when the question was close to the document's topic.
- **Documents are not trusted.** A PDF can contain hidden instructions for the AI. The model is told
  to treat sources as data, and links and images in an answer are shown as plain text. So a planted
  image cannot send data to a stranger. This lowers the risk but does not remove it.
- **Google's SDK instead of the Vercel AI SDK.** The Vercel AI SDK dropped the page numbers, and a
  citation in a long PDF is much less useful without one.
- **A failed answer leaves nothing behind.** The model gets 50 seconds. If it fails or takes too
  long, nothing is saved, and the user can ask again.
- **Usage is limited.** Each user can ask 60 questions per hour, because every question costs money.

The instructions for the model are in
[`lib/chat/groundedQuestion.ts`](lib/chat/groundedQuestion.ts), and the reasons for these decisions
are in [docs/DECISIONS.md](docs/DECISIONS.md).

## How well it works

The AI was checked by hand against the real Gemini API in August 2026:

| Check | Result |
| --- | --- |
| Five citations compared with the PDF | The passage was right all five times. The page was exact once and one page too early four times |
| Questions that the sources do not answer | The AI said that it could not answer |
| Twelve questions in one conversation | 5.8 to 10.8 seconds per answer |

This is a small sample. **There is no automated test of answer quality yet.** The automated tests
use a fake model, so they check the code around the AI and not the answers.

## The rest of the system

Built with Next.js 16, TypeScript, Prisma, Postgres (Neon), the Gemini File Search API, and Vercel
Blob and Queues.

- **Users are kept apart.** The app can only search an index that belongs to the user who asks. See
  [ADR 0001](docs/adr/0001-one-file-search-store-per-notebook.md).
- **Large PDFs upload directly** from the browser to private storage, up to 20 MB.
- **Indexing runs in a queue.** The same message can arrive twice without creating a second copy.
- **Tests check the security rules.** They try every API route without signing in, try each notebook
  route as the wrong user, and search the built browser code for secrets.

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

- Answer quality is checked only by hand, on a small sample.
- The page number in a citation can be one page too early.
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
