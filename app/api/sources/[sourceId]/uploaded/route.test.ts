import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { receiveUploadedPdf } from '@/lib/sources/receiveUploadedPdf'
import { POST } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/sources/receiveUploadedPdf', () => ({ receiveUploadedPdf: vi.fn() }))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const receiveUploadedPdfStub = vi.mocked(receiveUploadedPdf)

const sourceId = 'the-uploaded-source'

function sayTheUploadHasLanded(): [NextRequest, { params: Promise<{ sourceId: string }> }] {
  return [
    new NextRequest(`https://notebooklm.example/api/sources/${sourceId}/uploaded`, {
      method: 'POST',
    }),
    { params: Promise.resolve({ sourceId }) },
  ]
}

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  receiveUploadedPdfStub.mockReset()
  receiveUploadedPdfStub.mockResolvedValue({ outcome: 'received' })
})

describe('saying an upload has landed', () => {
  it('has the file taken delivery of for the signed-in user, on the source named in the path', async () => {
    await POST(...sayTheUploadHasLanded())

    expect(receiveUploadedPdfStub).toHaveBeenCalledWith('the-signed-in-user', sourceId)
  })

  it('is accepted rather than answered for, because the indexing is the queue’s to finish', async () => {
    const response = await POST(...sayTheUploadHasLanded())

    expect(response.status).toBe(202)
  })
})

describe('saying an upload has landed when the file is not a PDF', () => {
  it('is refused with what was wrong with it, which is what the reader is shown', async () => {
    receiveUploadedPdfStub.mockResolvedValue({
      outcome: 'refused',
      message: 'This file is not a PDF.',
    })

    const response = await POST(...sayTheUploadHasLanded())

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ message: 'This file is not a PDF.' })
  })
})

describe('saying an upload has landed on a source the sayer cannot have', () => {
  it('is answered as a source that is not there, never as one that is somebody else’s', async () => {
    receiveUploadedPdfStub.mockResolvedValue({ outcome: 'noSuchSource' })

    const response = await POST(...sayTheUploadHasLanded())

    expect(response.status).toBe(404)
    await expect(response.text()).resolves.not.toMatch(/forbidden|belongs|another/i)
  })
})

describe('saying an upload has landed without being signed in', () => {
  it('is refused before the file is read, and says nothing about the source', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await POST(...sayTheUploadHasLanded())

    expect(response.status).toBe(401)
    expect(receiveUploadedPdfStub).not.toHaveBeenCalled()
    await expect(response.text()).resolves.not.toMatch(/not found|does not exist|forbidden/i)
  })
})
