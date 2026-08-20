import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { createNotebookOwnedBy } from '@/lib/notebooks/notebookStore'
import { POST } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/notebooks/notebookStore', () => ({ createNotebookOwnedBy: vi.fn() }))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const createNotebookOwnedByStub = vi.mocked(createNotebookOwnedBy)

function createNotebookRequest(body: unknown): NextRequest {
  return new NextRequest('https://notebooklm.example/api/notebooks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  createNotebookOwnedByStub.mockReset()
  createNotebookOwnedByStub.mockResolvedValue({
    id: 'the-new-notebook',
    title: 'Roman aqueducts',
    fileSearchStoreName: null,
    createdAt: new Date('2026-08-20T12:00:00.000Z'),
  })
})

describe('creating a notebook', () => {
  it('creates it for whoever the session names, under the title they typed', async () => {
    const response = await POST(createNotebookRequest({ title: '  Roman aqueducts ' }))

    expect(response.status).toBe(201)
    expect(createNotebookOwnedByStub).toHaveBeenCalledWith('the-signed-in-user', 'Roman aqueducts')
  })

  it('answers with the id the browser needs to land on it', async () => {
    const response = await POST(createNotebookRequest({ title: 'Roman aqueducts' }))

    await expect(response.json()).resolves.toEqual({ notebookId: 'the-new-notebook' })
  })
})

describe('creating a notebook under a title that is no title', () => {
  it.each([
    ['a blank title', { title: '   ' }, 'Give the notebook a title.'],
    ['no title at all', {}, 'Give the notebook a title.'],
    ['a body that is not JSON', 'not json at all', 'Create a notebook with a title.'],
    ['a body that is not an object', '"a title"', 'Create a notebook with a title.'],
    ['a body that is a list rather than an object', [], 'Create a notebook with a title.'],
    [
      'a title past the length a title may be',
      { title: 'a'.repeat(121) },
      'A notebook title is at most 120 characters.',
    ],
    [
      'a title carrying a byte the database cannot store',
      { title: 'Roman\u0000aqueducts' },
      'A notebook title has to be a single line of plain text.',
    ],
  ])('is refused with something to fix, and creates nothing: %s', async (_case, body, message) => {
    const response = await POST(createNotebookRequest(body))

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ message })
    expect(createNotebookOwnedByStub).not.toHaveBeenCalled()
  })
})

describe('creating a notebook without being signed in', () => {
  beforeEach(() => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)
  })

  it('is refused before a title is so much as read, and creates nothing', async () => {
    const response = await POST(createNotebookRequest({ title: 'Roman aqueducts' }))

    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toEqual({ message: 'Sign in first.' })
    expect(createNotebookOwnedByStub).not.toHaveBeenCalled()
  })
})
