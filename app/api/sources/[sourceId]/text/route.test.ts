import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { getSourceTextOwnedBy } from '@/lib/notebooks/notebookStore'
import { GET } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/notebooks/notebookStore', () => ({ getSourceTextOwnedBy: vi.fn() }))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const getSourceTextOwnedByStub = vi.mocked(getSourceTextOwnedBy)

const sourceId = 'the-cited-source'

const storedText = { id: sourceId, textBody: 'The arches of the Aqua Claudia were laid in courses of tufa.' }

function askForTheText(): [NextRequest, { params: Promise<{ sourceId: string }> }] {
  return [
    new NextRequest(`https://notebooklm.example/api/sources/${sourceId}/text`),
    { params: Promise.resolve({ sourceId }) },
  ]
}

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  getSourceTextOwnedByStub.mockReset()
  getSourceTextOwnedByStub.mockResolvedValue(storedText)
})

describe('asking for the text a source stored', () => {
  it('is read for the signed-in reader, on the source named in the path', async () => {
    await GET(...askForTheText())

    expect(getSourceTextOwnedByStub).toHaveBeenCalledWith('the-signed-in-user', sourceId)
  })

  it('is answered with that text, which is what a cited passage is read against', async () => {
    const response = await GET(...askForTheText())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ source: storedText })
  })
})

describe('asking for the text of a source the asker cannot have', () => {
  it('is answered as a source that is not there, never as one that is somebody else’s', async () => {
    getSourceTextOwnedByStub.mockResolvedValue(null)

    const response = await GET(...askForTheText())

    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toEqual({ message: 'No such source.' })
  })
})

describe('asking for the text of a source without a session', () => {
  it('is refused before the source is looked for, so nothing is said about whether it exists', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await GET(...askForTheText())

    expect(response.status).toBe(401)
    expect(getSourceTextOwnedByStub).not.toHaveBeenCalled()
  })
})
