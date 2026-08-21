import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as declareUpload } from '@/app/api/notebooks/[notebookId]/sources/uploads/route'
import { GET as howFarTheSourcesHaveGot } from '@/app/api/notebooks/[notebookId]/sources/route'
import { POST as sayTheUploadHasLanded } from '@/app/api/sources/[sourceId]/uploaded/route'
import { POST as mintAnUploadToken } from '@/app/api/sources/uploads/token/route'
import {
  mintUploadTokenForStoredPdf,
  readLeadingBytesOfStoredPdf,
} from '@/lib/blob/uploadedPdfStore'
import { issueSession } from '@/lib/auth/session'
import { createNotebookOwnedBy } from '@/lib/notebooks/notebookStore'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'
import { createTestAccount, removeTestAccounts } from './testAccounts'

vi.mock('@/lib/blob/uploadedPdfStore', () => ({
  mintUploadTokenForStoredPdf: vi.fn(),
  readLeadingBytesOfStoredPdf: vi.fn(),
  deleteStoredPdf: vi.fn(),
}))
vi.mock('@/lib/ingestion/ingestionQueue', () => ({ publishSourceForIngestion: vi.fn() }))

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@blob-privacy-test.invalid'

/** What a Blob URL looks like, whatever store it names - the shape a leak would take. */
const A_BLOB_URL = /blob\.vercel-storage\.com|[a-z0-9]+\.public\.blob/i

let owner = ''
let session = ''
let notebookId = ''

type RequestDetails = NonNullable<ConstructorParameters<typeof NextRequest>[1]>

/** A request as the browser would send it: whatever the route needs, plus the session cookie. */
const signedIn = (url: string, init: RequestDetails = {}) =>
  new NextRequest(url, {
    ...init,
    headers: new Headers({
      ...Object.fromEntries(new Headers(init.headers)),
      cookie: `session=${encodeURIComponent(session)}`,
    }),
  })

/** Every answer the upload handshake gives its owner, from the declaration to the file landing. */
async function everythingTheApplicationAnswers(): Promise<{ where: string; body: string }[]> {
  const declared = await declareUpload(
    signedIn(`https://notebooklm.example/api/notebooks/${notebookId}/sources/uploads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        filename: 'aqueducts.pdf',
        sizeInBytes: 4_096,
        contentType: 'application/pdf',
      }),
    }),
    { params: Promise.resolve({ notebookId }) },
  )
  const declaration = await declared.text()
  const { sourceId } = JSON.parse(declaration) as { sourceId: string }

  // The minted token is not a leak and is not scanned as one: a write token reaching the browser
  // is how a client upload works at all, and C-14's own verification says so. What the answer
  // carrying it may not do is name the object beside it, in a form anything could read off.
  const minted = await mintAnUploadToken(
    signedIn('https://notebooklm.example/api/sources/uploads/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'blob.generate-client-token',
        payload: {
          pathname: blobPathnameForSource(sourceId),
          clientPayload: sourceId,
          multipart: false,
        },
      }),
    }),
  )

  const landed = await sayTheUploadHasLanded(
    signedIn(`https://notebooklm.example/api/sources/${sourceId}/uploaded`, { method: 'POST' }),
    { params: Promise.resolve({ sourceId }) },
  )

  const listed = await howFarTheSourcesHaveGot(
    signedIn(`https://notebooklm.example/api/notebooks/${notebookId}/sources`),
    { params: Promise.resolve({ notebookId }) },
  )

  return [
    { where: 'the declaration of the upload', body: declaration },
    { where: 'the minting of the upload token', body: await minted.text() },
    { where: 'the file having landed', body: await landed.text() },
    { where: 'the list of sources', body: await listed.text() },
  ]
}

beforeEach(async () => {
  vi.mocked(mintUploadTokenForStoredPdf).mockReset()
  vi.mocked(mintUploadTokenForStoredPdf).mockResolvedValue({
    type: 'blob.generate-client-token',
    clientToken: 'vercel_blob_client_a_token_for_one_object',
  })
  vi.mocked(readLeadingBytesOfStoredPdf).mockReset()
  vi.mocked(readLeadingBytesOfStoredPdf).mockResolvedValue(
    new Uint8Array(Buffer.from('%PDF-', 'latin1')),
  )

  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  session = await issueSession(owner)
  notebookId = (await createNotebookOwnedBy(owner, 'Roman aqueducts')).id
})

afterEach(async () => {
  await removeTestAccounts(testDomain)
})

describe('what the application answers a browser about a stored PDF', () => {
  it('is answered at all, without which every assertion below holds of nothing', async () => {
    const answers = await everythingTheApplicationAnswers()

    expect(answers.map(({ where }) => where)).toHaveLength(4)
    expect(answers.some(({ body }) => body.includes('aqueducts.pdf'))).toBe(true)
    expect(answers.some(({ body }) => body.includes('clientToken'))).toBe(true)
  })

  it('never carries the pathname the file is stored at, which the browser works out itself', async () => {
    for (const { where, body } of await everythingTheApplicationAnswers()) {
      // Matched on the prefix every derived pathname starts with rather than on one id, so an
      // answer carrying any source's pathname is caught and not only this source's.
      expect(body, where).not.toMatch(/sources\/[^"]*\.pdf/)
    }
  })

  it('never carries a Blob URL, which would be a readable copy of the file', async () => {
    for (const { where, body } of await everythingTheApplicationAnswers()) {
      expect(body, where).not.toMatch(A_BLOB_URL)
    }
  })

  it('would be caught carrying either, without which the searches above prove nothing', () => {
    const leaked = JSON.stringify({
      url: 'https://store123.public.blob.vercel-storage.com/sources/a-source.pdf',
      pathname: blobPathnameForSource('a-source'),
    })

    expect(leaked).toMatch(/sources\/[^"]*\.pdf/)
    expect(leaked).toMatch(A_BLOB_URL)
  })
})
