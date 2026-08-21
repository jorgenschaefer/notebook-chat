import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { deleteNotebook } from '@/lib/notebooks/deleteNotebook'
import { DELETE } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/notebooks/deleteNotebook', () => ({ deleteNotebook: vi.fn() }))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const deleteNotebookStub = vi.mocked(deleteNotebook)

const notebookId = 'the-notebook-being-deleted'

function askToDeleteIt(): [NextRequest, { params: Promise<{ notebookId: string }> }] {
  return [
    new NextRequest(`https://notebooklm.example/api/notebooks/${notebookId}`, {
      method: 'DELETE',
    }),
    { params: Promise.resolve({ notebookId }) },
  ]
}

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  deleteNotebookStub.mockReset()
  deleteNotebookStub.mockResolvedValue({ outcome: 'deleted' })
})

describe('deleting a notebook', () => {
  it('deletes it for the signed-in user, on the notebook named in the path', async () => {
    await DELETE(...askToDeleteIt())

    expect(deleteNotebookStub).toHaveBeenCalledWith('the-signed-in-user', notebookId)
  })

  it('answers with nothing at all, the notebook being what was asked about and gone', async () => {
    const response = await DELETE(...askToDeleteIt())

    expect(response.status).toBe(204)
    await expect(response.text()).resolves.toBe('')
  })
})

describe('deleting a notebook the asker cannot have', () => {
  it('is answered as a notebook that is not there, never as somebody else’s', async () => {
    deleteNotebookStub.mockResolvedValue({ outcome: 'noSuchNotebook' })

    const response = await DELETE(...askToDeleteIt())

    expect(response.status).toBe(404)
    await expect(response.text()).resolves.not.toMatch(/forbidden|belongs|another/i)
  })
})

describe('deleting a notebook that could not be taken out of the search index', () => {
  it('says so with the reason, and as something worth trying again', async () => {
    deleteNotebookStub.mockResolvedValue({
      outcome: 'notDeleted',
      message: 'This notebook could not be removed from the search index.',
    })

    const response = await DELETE(...askToDeleteIt())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({
      message: 'This notebook could not be removed from the search index.',
    })
  })
})

describe('deleting a notebook without being signed in', () => {
  it('is refused before anything is removed, and says nothing about the notebook', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await DELETE(...askToDeleteIt())

    expect(response.status).toBe(401)
    expect(deleteNotebookStub).not.toHaveBeenCalled()
    await expect(response.text()).resolves.not.toMatch(/not found|does not exist|forbidden/i)
  })
})
