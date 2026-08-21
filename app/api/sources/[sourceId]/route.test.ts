import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { deleteSourceFromNotebook } from '@/lib/sources/deleteSourceFromNotebook'
import { DELETE } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/sources/deleteSourceFromNotebook', () => ({
  deleteSourceFromNotebook: vi.fn(),
}))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const deleteSourceFromNotebookStub = vi.mocked(deleteSourceFromNotebook)

const sourceId = 'the-source-being-deleted'

function askToDeleteIt(): [NextRequest, { params: Promise<{ sourceId: string }> }] {
  return [
    new NextRequest(`https://notebooklm.example/api/sources/${sourceId}`, { method: 'DELETE' }),
    { params: Promise.resolve({ sourceId }) },
  ]
}

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  deleteSourceFromNotebookStub.mockReset()
  deleteSourceFromNotebookStub.mockResolvedValue({ outcome: 'deleted' })
})

describe('deleting a source', () => {
  it('deletes it for the signed-in user, on the source named in the path', async () => {
    await DELETE(...askToDeleteIt())

    expect(deleteSourceFromNotebookStub).toHaveBeenCalledWith('the-signed-in-user', sourceId)
  })

  it('answers with nothing at all, the source being what was asked about and gone', async () => {
    const response = await DELETE(...askToDeleteIt())

    expect(response.status).toBe(204)
    await expect(response.text()).resolves.toBe('')
  })
})

describe('deleting a source the asker cannot have', () => {
  it('is answered as a source that is not there, never as one that is somebody else’s', async () => {
    deleteSourceFromNotebookStub.mockResolvedValue({ outcome: 'noSuchSource' })

    const response = await DELETE(...askToDeleteIt())

    expect(response.status).toBe(404)
    await expect(response.text()).resolves.not.toMatch(/forbidden|belongs|another/i)
  })
})

describe('deleting a source that could not be taken out of the search index', () => {
  it('says so with the reason, and as something worth trying again', async () => {
    deleteSourceFromNotebookStub.mockResolvedValue({
      outcome: 'notDeleted',
      message: 'This source could not be removed from the search index.',
    })

    const response = await DELETE(...askToDeleteIt())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({
      message: 'This source could not be removed from the search index.',
    })
  })
})

describe('deleting a source without being signed in', () => {
  it('is refused before anything is removed, and says nothing about the source', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await DELETE(...askToDeleteIt())

    expect(response.status).toBe(401)
    expect(deleteSourceFromNotebookStub).not.toHaveBeenCalled()
    await expect(response.text()).resolves.not.toMatch(/not found|does not exist|forbidden/i)
  })
})
