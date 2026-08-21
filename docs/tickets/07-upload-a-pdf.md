---
id: 07
status: done
depends_on: [05]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Let a user upload a PDF to a notebook

## Satisfies
- **US-5.1** - a source row and a scoped upload token before any byte leaves the browser, then direct upload with progress
- **US-5.2** - notify reads the leading bytes, publishes the ingestion message, and answers `202`
- **US-5.3** - an oversized or non-PDF declaration is refused in the browser and again at the token route, minting nothing and creating no row
- **US-5.6** - the consumer creates and claims the store, uploads the PDF from Blob under the source id as `displayName`, polls, and marks `READY` only on `STATE_ACTIVE`
- **US-5.8** - leading bytes that are not `%PDF-` mark the source `FAILED`, delete the object, and publish nothing
- **US-5.9** - a token minted but never used leaves a `PENDING` source the user can delete
- **C-7** - declared size and type checked before the token; magic number checked after the bytes land
- **C-8** - bytes never pass through a route handler
- **C-14** - the Blob store is private, and no Blob URL or pathname appears in an API response body
- **C-1**, **C-5** - owner-scoped resolution and the daily source-addition limit, both reusing what tickets 03 and 05 built

## Preconditions
- Ticket 05 provides the `Source` model, the ingestion topic and consumer, the Gemini File Search adapter, and the per-notebook source cap.

## Touches
- The ingestion consumer from ticket 05 gains its second branch: read bytes from the private Blob object instead of from `textBody`. It stays one consumer with one status machine.
- The cross-tenant route registry from ticket 04, which gains the create-source, token and notify routes.
- The add-source dialog from ticket 05 gains its Upload tab beside the existing Paste text tab.

## Provides
- **The upload handshake, which is two calls and not one.** `@vercel/blob/client`'s `upload()` takes the pathname as a *client* argument and `onBeforeGenerateToken` cannot rewrite it, so the pathname cannot be derived from a row that does not exist yet. The sequence is:
  1. **Create-source route** - authorises, enforces the per-notebook cap and the daily limit, validates the declared filename, size and content type, creates the `PENDING` row with `title` set to the filename, and returns its id and nothing else. The filename is user input like any other: bound it to the same 120 characters a notebook title gets and **refuse** anything longer rather than truncating it, and never let it reach a pathname, which is derived from the id alone - so a separator or a traversal sequence in it is inert stored text.
  2. **The browser** derives `sources/{sourceId}.pdf` from that id and calls `upload()` against the token route.
  3. **Token route** (`handleUpload`) - re-derives the pathname from the row it finds, refuses if the client's pathname does not match a `PENDING` PDF source owned by this user, and mints a token scoped to that pathname.
  4. **Notify route, called by the browser** once `upload()` resolves - reads the stored object's leading bytes and either publishes the ingestion message or deletes the object and marks the source `FAILED`. It is an authenticated, owner-scoped route like any other.

  The token route must also configure the token itself: `maximumSizeInBytes` at 20 MB, `allowedContentTypes: ['application/pdf']`, and `addRandomSuffix: false` - the suffix would break the derived pathname that the notify route and the consumer both rely on to find the object.
- A Blob adapter over `@vercel/blob` - mint a client token, read an object, delete an object - as the only place the SDK is touched. Tickets 11 and 12 delete objects through it.

## Out of scope
- Any route that serves a PDF back to the browser, any signed read URL, and any embedded viewer. All are non-goals, and C-14 forbids the first two outright.
- A sweeper or cron that cleans up abandoned `PENDING` rows. US-5.9 makes deletion the recovery path deliberately.
- Multipart upload tuning. The 20 MB ceiling sits well under the threshold where it would matter.
- **Relying on `onUploadCompleted`.** `handleUpload` requires the callback, so supply it as a no-op and ignore its event: it is an unauthenticated webhook Vercel posts back to the token route, which the route's own auth guard refuses, harmlessly, because `upload()` resolves on the direct-to-Blob write rather than on the callback. Depending on it would force a fourth exemption into ticket 03's route-table test for a handler that must answer `200` without a session. US-5.2 describes the browser notifying the API, and that is the shape to build.
- Source formats beyond PDF.

## Verification
- C-8 cannot be proved by a passing request; assert that no route handler accepts a multipart body. The real proof is the manual 15 MB upload ticket 13 records.
- **C-14 is about read access, and the client-upload token is not a violation of it.** The spec's own verification for C-14 asserts that the client-upload token is minted with private access, so a write token reaching the browser is the design, not a leak. What must not appear in any response body is a Blob **URL or pathname** - and under the handshake above none does, because the create-source route returns only an id and the client derives the pathname itself. Assert that over response bodies, not over the rendered page.
- **US-5.6 is pinned here, end to end, for the PDF path** - store claimed, PDF uploaded from Blob under the source id as `displayName`, polled, `READY` only on `STATE_ACTIVE`. Ticket 05 built and tested that machinery for the text path; this ticket owns the criterion and must drive it through a PDF.
- **US-5.3 is pinned at the create-source route, not the token route.** `onBeforeGenerateToken` receives only the pathname, the client payload and the multipart flag - it never sees a declared size or content type, so C-7's "before an upload token is minted" check lives one step earlier, where the declaration arrives. A client-side check the server does not repeat is not a check; assert the refusal server-side and assert that no `Source` row was created. Assert the token configuration separately, since Blob enforcing the 20 MB ceiling is a second line that does not replace the first.

## Record
**Commit:** 35a49fc

**Decisions:**
- `@vercel/blob@2.8.0` types `onUploadCompleted` as optional and registers no callback URL without it, so it is omitted rather than supplied as the no-op the ticket prescribed. The ticket's premise - that `handleUpload` requires it - is stale for this version, and omitting it means Vercel never posts the unauthenticated webhook at all rather than posting one this application refuses - `lib/blob/uploadedPdfStore.ts:36`.
- Importing `@vercel/blob/client` in a client component puts the *names* `BLOB_READ_WRITE_TOKEN` and `VERCEL_OIDC_TOKEN` into the browser bundle: the SDK's client upload shares a module with the calls that read credentials from the environment, on a branch a client upload never takes. No value reaches the browser (only a `NEXT_PUBLIC_` variable is ever inlined, and the suite asserts none exists). C-4's name grep therefore no longer covers those two; in their place the bundle is scanned for what the names stand for - a Blob token and a JWT, each with a canary proving the scan bites - and this application's own source is still scanned by name, which is where the grep still means something - `tests/integration/clientSecrets.test.ts:20`.
- A PDF source's `blobPathname` is written inside the same transaction that creates the row, immediately after the insert, because the pathname is derived from the id the insert assigns. Rejected deriving it at each caller instead, which would leave the column the spec's Domain section names either empty or written by whoever remembered - `lib/notebooks/notebookStore.ts:170`.
- The stored column, not the derivation, is what the token route checks the browser's pathname against. Both would agree today; the column is what the notify route and the consumer read the object back by, so it is the one authority on where the object is - `app/api/sources/uploads/token/route.ts:47`.
- The browser names the source it wants a token for in `upload()`'s `clientPayload`, since `onBeforeGenerateToken` is handed a pathname and no route parameters. Rejected parsing the id back out of the pathname, which would make the naming convention load-bearing in a second place - `app/notebooks/[notebookId]/addUploadedPdfSourceFromBrowser.ts:42`.
- Both routes the handshake adds answer `404` for a source that is not the caller's, and the token route answers `404` before the SDK is reached at all, so a missing Blob credential cannot turn a tenancy refusal into something else. What it answers `400` for is a body the store will not recognise; a store that cannot mint is answered the same way, which reads as a client error in the metrics and is logged as what it is - `app/api/sources/uploads/token/route.ts:66`.
- The notify route requires the source to be `PENDING`, which US-5.2 leaves it as, so a source the queue has already picked up is not judged twice. Two notifications arriving together therefore both publish, under one idempotency key, and the queue delivers once - `lib/notebooks/notebookStore.ts:325`.
- An upload whose stored object has no bytes at all is reported as one that did not finish rather than as a file that is not a PDF; the two messages are the only thing the owner has to act on - `lib/sources/receiveUploadedPdf.ts:47`.
- A declared content type of `''` - which some browsers report for a file with no MIME mapping - is refused, following C-7's "content type is not `application/pdf`" literally rather than deferring to the magic-number check. A real PDF can therefore be refused before it is sent on a machine whose browser cannot name it - `lib/sources/uploadedPdfSource.ts:56`.

**Unresolved:**
- Privacy of the stored objects rests on the Blob store's own access mode, fixed as private when the store is created (`CLOUD_SETUP.md`), not on anything this code enforces: the SDK's client token carries no `access`, so a browser could ask to write a public object. The call this application makes passes `access: 'private'` and a test pins it, which is C-14's named verification in the only form the SDK allows; the residual risk is that a hand-driven upload against a store that was created public would be readable. Deleting the source removes the object either way.
- The tab strip does not implement the ARIA tabs keyboard pattern - no roving `tabindex`, no arrow keys. Both tabs are reachable and operable by Tab and Enter. Left for whoever adds the second tab strip in this application, so the pattern is decided once rather than here.
- Neither the token route nor the notify route is rate-limited; only source creation is, which is where C-5 puts the limit. An authenticated user can mint tokens and ask for leading-byte reads against their own waiting sources without bound.
