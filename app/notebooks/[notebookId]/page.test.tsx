// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { notFound, redirect } from 'next/navigation'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserId } from '@/lib/auth/currentUser'
import { getNotebookOwnedBy } from '@/lib/notebooks/notebookStore'
import NotebookPage from './page'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserId: vi.fn() }))
vi.mock('@/lib/notebooks/notebookStore', () => ({ getNotebookOwnedBy: vi.fn() }))
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not found')
  }),
  redirect: vi.fn(() => {
    throw new Error('redirected')
  }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

const getCurrentUserIdStub = vi.mocked(getCurrentUserId)
const getNotebookOwnedByStub = vi.mocked(getNotebookOwnedBy)
const notFoundStub = vi.mocked(notFound)
const redirectStub = vi.mocked(redirect)

function openNotebook(notebookId = 'aqueducts') {
  return NotebookPage({ params: Promise.resolve({ notebookId }) })
}

beforeEach(() => {
  getCurrentUserIdStub.mockReset()
  getCurrentUserIdStub.mockResolvedValue('the-signed-in-user')
  getNotebookOwnedByStub.mockReset()
  getNotebookOwnedByStub.mockResolvedValue({
    id: 'aqueducts',
    title: 'Roman aqueducts',
    fileSearchStoreName: null,
    createdAt: new Date('2026-08-20T12:00:00.000Z'),
  })
  notFoundStub.mockClear()
  redirectStub.mockClear()
})

describe('a notebook a user opens', () => {
  it("is looked for among that user's own, and among nobody else's", async () => {
    await openNotebook('aqueducts')

    expect(getNotebookOwnedByStub).toHaveBeenCalledWith('the-signed-in-user', 'aqueducts')
  })

  it('names itself in the top bar, so the reader knows which notebook they are in', async () => {
    expect(renderToStaticMarkup(await openNotebook())).toContain('Roman aqueducts')
  })

  it('opens with the sources pane ahead of the conversation, which puts it on the left', async () => {
    document.body.innerHTML = renderToStaticMarkup(await openNotebook())

    const sources = screen.getByRole('region', { name: 'Sources' })
    const conversation = screen.getByRole('region', { name: 'Conversation' })

    expect(sources.compareDocumentPosition(conversation) & Node.DOCUMENT_POSITION_FOLLOWING).
      toBeTruthy()
  })

  it('gives the conversation the wider share of the two, and stacks them where there is no room', async () => {
    // The only place this can be pinned: a media query has no effect in a test renderer, so what
    // is checked is the rule that produces it - one column until `md`, three from `md` up, of
    // which the sources pane takes one and the conversation the other two.
    const markup = renderToStaticMarkup(await openNotebook())
    document.body.innerHTML = markup

    expect(markup).toContain('md:grid-cols-3')
    expect(screen.getByRole('region', { name: 'Sources' }).className).toContain('md:col-span-1')
    expect(screen.getByRole('region', { name: 'Conversation' }).className).toContain(
      'md:col-span-2',
    )
  })
})

describe("a notebook that is not the reader's to open", () => {
  it('is not there, whether it belongs to somebody else or to nobody at all', async () => {
    getNotebookOwnedByStub.mockResolvedValue(null)

    await expect(openNotebook('somebody-elses-notebook')).rejects.toThrow('not found')
    expect(notFoundStub).toHaveBeenCalled()
  })
})

describe('a notebook opened by a visitor who is not signed in', () => {
  it('sends them to the sign-in page without a notebook being looked for', async () => {
    getCurrentUserIdStub.mockResolvedValue(null)

    await expect(openNotebook()).rejects.toThrow('redirected')
    expect(redirectStub).toHaveBeenCalledWith('/sign-in')
    expect(getNotebookOwnedByStub).not.toHaveBeenCalled()
  })
})
