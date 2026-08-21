import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import {
  getSourcesInNotebookOwnedBy,
  MAXIMUM_SOURCES_PER_NOTEBOOK,
} from '@/lib/notebooks/notebookStore'
import { addPastedTextSourceToNotebook } from '@/lib/sources/addPastedTextSourceToNotebook'
import { GET, POST } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/notebooks/notebookStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/notebooks/notebookStore')>()),
  getSourcesInNotebookOwnedBy: vi.fn(),
}))
vi.mock('@/lib/sources/addPastedTextSourceToNotebook', () => ({
  addPastedTextSourceToNotebook: vi.fn(),
}))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const getSourcesInNotebookOwnedByStub = vi.mocked(getSourcesInNotebookOwnedBy)
const addPastedTextSourceToNotebookStub = vi.mocked(addPastedTextSourceToNotebook)

const notebookId = 'the-notebook'

function addSourceRequest(body: unknown): [NextRequest, { params: Promise<{ notebookId: string }> }] {
  const request = new NextRequest(
    `https://notebooklm.example/api/notebooks/${notebookId}/sources`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    },
  )

  return [request, { params: Promise.resolve({ notebookId }) }]
}

function howFarTheSourcesHaveGotRequest(): [
  NextRequest,
  { params: Promise<{ notebookId: string }> },
] {
  return [
    new NextRequest(`https://notebooklm.example/api/notebooks/${notebookId}/sources`),
    { params: Promise.resolve({ notebookId }) },
  ]
}

const pastedText = { title: 'Aqueduct maintenance', body: 'The arches were laid in courses.' }

const indexing = {
  id: 'the-new-source',
  title: 'Aqueduct maintenance',
  kind: 'TEXT' as const,
  status: 'INDEXING' as const,
  errorMessage: null,
}

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  addPastedTextSourceToNotebookStub.mockReset()
  addPastedTextSourceToNotebookStub.mockResolvedValue({
    outcome: 'added',
    sourceId: 'the-new-source',
  })
  getSourcesInNotebookOwnedByStub.mockReset()
  getSourcesInNotebookOwnedByStub.mockResolvedValue([indexing])
})

describe('how far the sources in a notebook have got', () => {
  it('is read for the notebook named, and for whoever the session names', async () => {
    await GET(...howFarTheSourcesHaveGotRequest())

    expect(getSourcesInNotebookOwnedByStub).toHaveBeenCalledWith('the-signed-in-user', notebookId)
  })

  it('is answered as the list itself, which is what the reader is watching change', async () => {
    const response = await GET(...howFarTheSourcesHaveGotRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ sources: [indexing] })
  })

  it('is nothing to answer without a session, and nothing to look up either', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await GET(...howFarTheSourcesHaveGotRequest())

    expect(response.status).toBe(401)
    expect(getSourcesInNotebookOwnedByStub).not.toHaveBeenCalled()
  })

  it('is a notebook that is not there when it is not the reader’s, never one that is theirs', async () => {
    getSourcesInNotebookOwnedByStub.mockResolvedValue(null)

    const response = await GET(...howFarTheSourcesHaveGotRequest())

    expect(response.status).toBe(404)
    await expect(response.text()).resolves.not.toMatch(/forbidden|belongs|another/i)
  })
})

describe('adding a pasted-text source', () => {
  it('adds it to the named notebook for whoever the session names', async () => {
    const response = await POST(...addSourceRequest(pastedText))

    expect(response.status).toBe(202)
    expect(addPastedTextSourceToNotebookStub).toHaveBeenCalledWith(
      'the-signed-in-user',
      notebookId,
      pastedText,
    )
  })

  it('answers before the source is indexed, since indexing is not what the caller waited for', async () => {
    const response = await POST(...addSourceRequest(pastedText))

    expect(response.status).toBe(202)
    await expect(response.json()).resolves.toEqual({ sourceId: 'the-new-source' })
  })

  it('adds it under the title and body as read, not as typed', async () => {
    await POST(...addSourceRequest({ title: '  Aqueduct maintenance ', body: ' The arches. ' }))

    expect(addPastedTextSourceToNotebookStub).toHaveBeenCalledWith(
      'the-signed-in-user',
      notebookId,
      { title: 'Aqueduct maintenance', body: 'The arches.' },
    )
  })
})

describe('adding a pasted-text source that is no source', () => {
  it.each([
    ['a blank body', { title: 'A title', body: '  ' }, 400],
    ['no body at all', { title: 'A title' }, 400],
    ['a blank title', { title: ' ', body: 'The arches.' }, 400],
    ['a body that is not JSON', 'not json at all', 400],
    ['a body that is not an object', '"just a string"', 400],
  ])('is refused with something to fix: %s', async (_case, body, status) => {
    const response = await POST(...addSourceRequest(body))

    expect(response.status).toBe(status)
    expect(addPastedTextSourceToNotebookStub).not.toHaveBeenCalled()
  })

  it('says what to fix, in the words the rule itself composed', async () => {
    const response = await POST(...addSourceRequest({ title: 'A title', body: '  ' }))

    await expect(response.json()).resolves.toEqual({
      message: 'Paste the text you want to ask questions about.',
    })
  })
})

describe('adding a pasted-text source to a notebook the adder cannot have', () => {
  it('is answered as a notebook that is not there, never as one that is somebody else’s', async () => {
    addPastedTextSourceToNotebookStub.mockResolvedValue({ outcome: 'noSuchNotebook' })

    const response = await POST(...addSourceRequest(pastedText))

    expect(response.status).toBe(404)
    await expect(response.text()).resolves.not.toMatch(/forbidden|belongs|another/i)
  })
})

describe('adding a pasted-text source to a notebook with no room left', () => {
  it('is refused as a conflict rather than as something to wait out', async () => {
    addPastedTextSourceToNotebookStub.mockResolvedValue({ outcome: 'notebookIsFull' })

    const response = await POST(...addSourceRequest(pastedText))

    expect(response.status).toBe(409)
    expect(response.headers.get('retry-after')).toBeNull()
  })

  it('names the limit, so the reader knows what would have to change', async () => {
    addPastedTextSourceToNotebookStub.mockResolvedValue({ outcome: 'notebookIsFull' })

    const response = await POST(...addSourceRequest(pastedText))

    await expect(response.json()).resolves.toEqual({
      message: `A notebook holds at most ${MAXIMUM_SOURCES_PER_NOTEBOOK} sources.`,
    })
  })

  // Spelt out rather than composed from the constant: every other test here reads the same
  // constant the code does, so between them they would agree on any number at all.
  it('names twenty, which is the number a notebook actually holds', async () => {
    addPastedTextSourceToNotebookStub.mockResolvedValue({ outcome: 'notebookIsFull' })

    const response = await POST(...addSourceRequest(pastedText))

    await expect(response.json()).resolves.toEqual({
      message: 'A notebook holds at most 20 sources.',
    })
  })
})

describe('adding a pasted-text source after a day of adding them', () => {
  const refusedUntil = new Date('2026-08-22T00:00:00.000Z')

  beforeEach(() => {
    addPastedTextSourceToNotebookStub.mockResolvedValue({
      outcome: 'rateLimited',
      resetsAt: refusedUntil,
      retryAfterSeconds: 3_600,
    })
  })

  it('is refused with a moment at which it may be tried again', async () => {
    const response = await POST(...addSourceRequest(pastedText))

    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('3600')
  })

  it('names that moment in the body too, where a reader will see it', async () => {
    const response = await POST(...addSourceRequest(pastedText))

    const answered = (await response.json()) as { message: string; resetsAt: string }

    expect(answered.resetsAt).toBe(refusedUntil.toISOString())
    expect(answered.message).toMatch(/00:00 UTC on 22 August 2026/)
  })
})

describe('adding a pasted-text source without being signed in', () => {
  it('is refused before anything is read, and says nothing about the notebook', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await POST(...addSourceRequest(pastedText))

    expect(response.status).toBe(401)
    expect(addPastedTextSourceToNotebookStub).not.toHaveBeenCalled()
    await expect(response.text()).resolves.not.toMatch(/not found|does not exist|forbidden/i)
  })
})
