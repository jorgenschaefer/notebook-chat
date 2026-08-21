import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { MAXIMUM_SOURCES_PER_NOTEBOOK } from '@/lib/notebooks/notebookStore'
import { addUploadedPdfSourceToNotebook } from '@/lib/sources/addUploadedPdfSourceToNotebook'
import { MAXIMUM_UPLOADED_PDF_BYTES } from '@/lib/sources/uploadedPdfSource'
import { POST } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/sources/addUploadedPdfSourceToNotebook', () => ({
  addUploadedPdfSourceToNotebook: vi.fn(),
}))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const addUploadedPdfSourceToNotebookStub = vi.mocked(addUploadedPdfSourceToNotebook)

const notebookId = 'the-notebook'

const declared = {
  filename: 'aqueducts.pdf',
  sizeInBytes: 4_096,
  contentType: 'application/pdf',
}

function declareUploadRequest(
  body: unknown,
): [NextRequest, { params: Promise<{ notebookId: string }> }] {
  const request = new NextRequest(
    `https://notebooklm.example/api/notebooks/${notebookId}/sources/uploads`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    },
  )

  return [request, { params: Promise.resolve({ notebookId }) }]
}

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  addUploadedPdfSourceToNotebookStub.mockReset()
  addUploadedPdfSourceToNotebookStub.mockResolvedValue({
    outcome: 'added',
    sourceId: 'the-new-source',
  })
})

describe('declaring a PDF upload', () => {
  it('creates the source it will be stored against, under the notebook it was declared for', async () => {
    const response = await POST(...declareUploadRequest(declared))

    expect(response.status).toBe(201)
    expect(addUploadedPdfSourceToNotebookStub).toHaveBeenCalledWith(
      'the-signed-in-user',
      notebookId,
      'aqueducts.pdf',
    )
  })

  it('answers with the source’s id and nothing else, so no pathname is ever handed out', async () => {
    const response = await POST(...declareUploadRequest(declared))

    await expect(response.json()).resolves.toEqual({ sourceId: 'the-new-source' })
  })

  it('is refused when it declares more bytes than an upload may carry', async () => {
    const response = await POST(
      ...declareUploadRequest({ ...declared, sizeInBytes: MAXIMUM_UPLOADED_PDF_BYTES + 1 }),
    )

    expect(response.status).toBe(400)
    await expect(response.text()).resolves.toMatch(/20 MB/)
  })

  it('is refused when it declares a content type that is not a PDF', async () => {
    const response = await POST(
      ...declareUploadRequest({ ...declared, contentType: 'application/zip' }),
    )

    expect(response.status).toBe(400)
    await expect(response.text()).resolves.toMatch(/PDF/)
  })

  it('is refused when its filename is longer than a title may be', async () => {
    const response = await POST(
      ...declareUploadRequest({ ...declared, filename: `${'a'.repeat(121)}.pdf` }),
    )

    expect(response.status).toBe(400)
    await expect(response.text()).resolves.toMatch(/120 characters/)
  })

  it.each([
    ['over the size limit', { ...declared, sizeInBytes: MAXIMUM_UPLOADED_PDF_BYTES + 1 }],
    ['of the wrong type', { ...declared, contentType: 'application/zip' }],
    ['nothing this route was asked to read', 'not json at all'],
  ])('creates no source when the declaration is %s', async (_, body) => {
    await POST(...declareUploadRequest(body))

    expect(addUploadedPdfSourceToNotebookStub).not.toHaveBeenCalled()
  })
})

describe('declaring a PDF upload to a notebook the declarer cannot have', () => {
  it('is answered as a notebook that is not there, never as one that is somebody else’s', async () => {
    addUploadedPdfSourceToNotebookStub.mockResolvedValue({ outcome: 'noSuchNotebook' })

    const response = await POST(...declareUploadRequest(declared))

    expect(response.status).toBe(404)
    await expect(response.text()).resolves.not.toMatch(/forbidden|belongs|another/i)
  })
})

describe('declaring a PDF upload to a notebook with no room left', () => {
  it('is refused as a conflict rather than as something to wait out', async () => {
    addUploadedPdfSourceToNotebookStub.mockResolvedValue({ outcome: 'notebookIsFull' })

    const response = await POST(...declareUploadRequest(declared))

    expect(response.status).toBe(409)
    expect(response.headers.get('retry-after')).toBeNull()
    await expect(response.json()).resolves.toEqual({
      message: `A notebook holds at most ${MAXIMUM_SOURCES_PER_NOTEBOOK} sources.`,
    })
  })
})

describe('declaring a PDF upload after a day of adding sources', () => {
  it('is refused with a moment at which it may be tried again', async () => {
    addUploadedPdfSourceToNotebookStub.mockResolvedValue({
      outcome: 'rateLimited',
      resetsAt: new Date('2026-08-22T00:00:00.000Z'),
      retryAfterSeconds: 3_600,
    })

    const response = await POST(...declareUploadRequest(declared))

    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('3600')
  })
})

describe('declaring a PDF upload without being signed in', () => {
  it('is refused before anything is read, and says nothing about the notebook', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await POST(...declareUploadRequest(declared))

    expect(response.status).toBe(401)
    expect(addUploadedPdfSourceToNotebookStub).not.toHaveBeenCalled()
    await expect(response.text()).resolves.not.toMatch(/not found|does not exist|forbidden/i)
  })
})
