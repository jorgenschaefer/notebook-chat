import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { mintUploadTokenForStoredPdf } from '@/lib/blob/uploadedPdfStore'
import { getSourceAwaitingItsUploadOwnedBy } from '@/lib/notebooks/notebookStore'
import { blobPathnameForSource } from '@/lib/sources/uploadedPdfSource'
import { POST } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/blob/uploadedPdfStore', () => ({ mintUploadTokenForStoredPdf: vi.fn() }))
vi.mock('@/lib/notebooks/notebookStore', () => ({ getSourceAwaitingItsUploadOwnedBy: vi.fn() }))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const mintUploadTokenForStoredPdfStub = vi.mocked(mintUploadTokenForStoredPdf)
const getSourceAwaitingItsUploadOwnedByStub = vi.mocked(getSourceAwaitingItsUploadOwnedBy)

const sourceId = 'the-waiting-source'
const itsPathname = blobPathnameForSource(sourceId)

const askForATokenTo = (pathname: string, saying: string | null = sourceId) =>
  new NextRequest('https://notebooklm.example/api/sources/uploads/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'blob.generate-client-token',
      payload: { pathname, clientPayload: saying, multipart: false },
    }),
  })

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  getSourceAwaitingItsUploadOwnedByStub.mockReset()
  getSourceAwaitingItsUploadOwnedByStub.mockResolvedValue({
    id: sourceId,
    blobPathname: itsPathname,
  })
  mintUploadTokenForStoredPdfStub.mockReset()
  mintUploadTokenForStoredPdfStub.mockResolvedValue({
    type: 'blob.generate-client-token',
    clientToken: 'a token for one object',
  })
})

describe('a token asked for by the owner of the source waiting for the file', () => {
  it('is minted for the source the id names, read as that owner’s and no one else’s', async () => {
    await POST(askForATokenTo(itsPathname))

    expect(getSourceAwaitingItsUploadOwnedByStub).toHaveBeenCalledWith(
      'the-signed-in-user',
      sourceId,
    )
  })

  it('permits one PDF of at most twenty megabytes, written exactly where it was asked for', async () => {
    await POST(askForATokenTo(itsPathname))

    expect(mintUploadTokenForStoredPdfStub).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: 'blob.generate-client-token' }),
      {
        // Spelt out rather than read off the constant the route reads: between them they would
        // otherwise agree on any ceiling at all.
        maximumSizeInBytes: 20 * 1024 * 1024,
        allowedContentTypes: ['application/pdf'],
        // Both stated rather than left to what the store would have done anyway. A suffix of the
        // store's choosing would put the object somewhere the source's pathname does not point,
        // which is where everything afterwards looks; and a source stays waiting until the queue
        // picks it up, so a second token can be asked for after the first file has landed and
        // been judged - what it must not be able to do is write over what was judged.
        addRandomSuffix: false,
        allowOverwrite: false,
      },
    )
  })

  it('is answered with the token the store minted, which is all the browser needs', async () => {
    const response = await POST(askForATokenTo(itsPathname))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      type: 'blob.generate-client-token',
      clientToken: 'a token for one object',
    })
  })
})

describe('a token asked for by anybody the file is not waiting on', () => {
  it('is refused when the id names no source of theirs, as a made-up id is refused', async () => {
    getSourceAwaitingItsUploadOwnedByStub.mockResolvedValue(null)

    const response = await POST(askForATokenTo(itsPathname))

    expect(response.status).toBe(404)
    expect(mintUploadTokenForStoredPdfStub).not.toHaveBeenCalled()
    await expect(response.text()).resolves.not.toMatch(/forbidden|belongs|another/i)
  })

  it('is refused when the pathname is not the one that source is stored at', async () => {
    const response = await POST(askForATokenTo('sources/somebody-elses-source.pdf'))

    expect(response.status).toBe(404)
    expect(mintUploadTokenForStoredPdfStub).not.toHaveBeenCalled()
  })

  it('is refused when the pathname is a place of the asker’s own choosing', async () => {
    const response = await POST(askForATokenTo('anything-at-all.pdf'))

    expect(response.status).toBe(404)
    expect(mintUploadTokenForStoredPdfStub).not.toHaveBeenCalled()
  })

  it('is refused when no source is named at all', async () => {
    const response = await POST(askForATokenTo(itsPathname, null))

    expect(response.status).toBe(404)
    expect(getSourceAwaitingItsUploadOwnedByStub).not.toHaveBeenCalled()
    expect(mintUploadTokenForStoredPdfStub).not.toHaveBeenCalled()
  })
})

describe('a token asked for without being signed in', () => {
  it('is refused before the store is asked for anything at all', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await POST(askForATokenTo(itsPathname))

    expect(response.status).toBe(401)
    expect(mintUploadTokenForStoredPdfStub).not.toHaveBeenCalled()
    await expect(response.text()).resolves.not.toMatch(/not found|does not exist|forbidden/i)
  })
})

describe('a token the store would not mint', () => {
  it('is refused rather than answered as if the application had come apart', async () => {
    mintUploadTokenForStoredPdfStub.mockRejectedValue(new Error('no token found'))
    const complained = vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await POST(askForATokenTo(itsPathname))

    expect(response.status).toBe(400)
    // The reason survives where an operator can read it: nothing else on this path records it.
    expect(complained).toHaveBeenCalled()

    complained.mockRestore()
  })
})
