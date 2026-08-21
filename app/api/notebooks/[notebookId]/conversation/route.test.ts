import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { clearConversationInNotebookOwnedBy } from '@/lib/notebooks/notebookStore'
import { DELETE } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/notebooks/notebookStore', () => ({
  clearConversationInNotebookOwnedBy: vi.fn(),
}))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const clearConversationInNotebookOwnedByStub = vi.mocked(clearConversationInNotebookOwnedBy)

const notebookId = 'the-notebook'

const clear = () =>
  DELETE(
    new NextRequest(`https://notebooklm.example/api/notebooks/${notebookId}/conversation`, {
      method: 'DELETE',
    }),
    { params: Promise.resolve({ notebookId }) },
  )

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  clearConversationInNotebookOwnedByStub.mockReset()
  clearConversationInNotebookOwnedByStub.mockResolvedValue(true)
})

describe('a signed-in reader clearing a conversation', () => {
  it('clears the one held by the notebook the path named, as that reader', async () => {
    await clear()

    expect(clearConversationInNotebookOwnedByStub).toHaveBeenCalledWith(
      'the-signed-in-user',
      notebookId,
    )
  })

  it('is answered that it is done, with nothing to read', async () => {
    const response = await clear()

    expect(response.status).toBe(204)
  })
})

describe('a stranger clearing a conversation', () => {
  it('is refused, and nothing is cleared', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await clear()

    expect(response.status).toBe(401)
    expect(clearConversationInNotebookOwnedByStub).not.toHaveBeenCalled()
  })
})

describe('a reader clearing the conversation of a notebook that is not theirs', () => {
  it('is told there is no such notebook, rather than whose it is', async () => {
    clearConversationInNotebookOwnedByStub.mockResolvedValue(false)

    const response = await clear()

    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toEqual({ message: 'No such notebook.' })
  })
})
