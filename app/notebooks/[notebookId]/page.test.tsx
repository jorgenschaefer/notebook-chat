// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { notFound, redirect } from 'next/navigation'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserId } from '@/lib/auth/currentUser'
import {
  getConversationInNotebookOwnedBy,
  getNotebookOwnedBy,
  getSourcesInNotebookOwnedBy,
  type ConversationTurn,
  type ListedSource,
} from '@/lib/notebooks/notebookStore'
import { DeleteNotebookMenu } from '../deleteNotebookMenu'
import { NotebookPanes } from './notebookPanes'
import NotebookPage from './page'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserId: vi.fn() }))
vi.mock('@/lib/notebooks/notebookStore', () => ({
  getConversationInNotebookOwnedBy: vi.fn(),
  getNotebookOwnedBy: vi.fn(),
  getSourcesInNotebookOwnedBy: vi.fn(),
}))
// Wrapped rather than replaced: the panes below are rendered by the real ones, and what the page
// handed them is read off the wrapper.
vi.mock('./notebookPanes', async (importOriginal) => ({
  NotebookPanes: vi.fn((await importOriginal<typeof import('./notebookPanes')>()).NotebookPanes),
}))
// Wrapped the same way: which notebook the top bar would delete is not something the rendered
// page says, and deleting the wrong one is the mistake worth pinning.
vi.mock('../deleteNotebookMenu', async (importOriginal) => ({
  DeleteNotebookMenu: vi.fn(
    (await importOriginal<typeof import('../deleteNotebookMenu')>()).DeleteNotebookMenu,
  ),
}))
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
const getSourcesInNotebookOwnedByStub = vi.mocked(getSourcesInNotebookOwnedBy)
const getConversationInNotebookOwnedByStub = vi.mocked(getConversationInNotebookOwnedBy)
const notebookPanesStub = vi.mocked(NotebookPanes)
const deleteNotebookMenuStub = vi.mocked(DeleteNotebookMenu)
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
  getSourcesInNotebookOwnedByStub.mockReset()
  getSourcesInNotebookOwnedByStub.mockResolvedValue([])
  getConversationInNotebookOwnedByStub.mockReset()
  getConversationInNotebookOwnedByStub.mockResolvedValue([])
  notebookPanesStub.mockClear()
  deleteNotebookMenuStub.mockClear()
  notFoundStub.mockClear()
  redirectStub.mockClear()
})

function source(title: string): ListedSource {
  return {
    id: title.toLowerCase().replaceAll(' ', '-'),
    title,
    kind: 'TEXT',
    status: 'READY',
    errorMessage: null,
  }
}

async function openTheSourcesPane(): Promise<HTMLElement> {
  document.body.innerHTML = renderToStaticMarkup(await openNotebook())

  return screen.getByRole('region', { name: 'Sources' })
}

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

describe('the sources a notebook holds', () => {
  it('are read for the reader who opened it, and for the notebook they opened', async () => {
    await openNotebook('aqueducts')

    expect(getSourcesInNotebookOwnedByStub).toHaveBeenCalledWith('the-signed-in-user', 'aqueducts')
  })

  it('are listed in the pane the notebook keeps for them', async () => {
    getSourcesInNotebookOwnedByStub.mockResolvedValue([
      source('Aqueduct maintenance'),
      source('Arch construction'),
    ])

    const pane = await openTheSourcesPane()

    expect(within(pane).getByText('Aqueduct maintenance')).toBeDefined()
    expect(within(pane).getByText('Arch construction')).toBeDefined()
  })

  it('say how far each of them has got, which is what a reader is waiting on', async () => {
    getSourcesInNotebookOwnedByStub.mockResolvedValue([
      { ...source('Aqueduct maintenance'), status: 'INDEXING' },
    ])

    expect(within(await openTheSourcesPane()).getByText('Indexing')).toBeDefined()
  })

  it('are watched for the notebook they are in, so what arrives arrives on this list', async () => {
    await openTheSourcesPane()

    expect(notebookPanesStub.mock.calls[0][0]).toMatchObject({ notebookId: 'aqueducts' })
  })

  it('are added from the pane that lists them, rather than from somewhere else', async () => {
    const pane = await openTheSourcesPane()

    expect(within(pane).getByRole('button', { name: 'Add source' })).toBeDefined()
  })

  it('are a notebook that is not there when there is no list to read, not an empty pane', async () => {
    getSourcesInNotebookOwnedByStub.mockResolvedValue(null)

    await expect(openNotebook()).rejects.toThrow('not found')
    expect(notFoundStub).toHaveBeenCalled()
  })

  it('are not looked for at all when the notebook is not the reader’s to open', async () => {
    getNotebookOwnedByStub.mockResolvedValue(null)

    await expect(openNotebook('somebody-elses-notebook')).rejects.toThrow('not found')
    expect(getSourcesInNotebookOwnedByStub).not.toHaveBeenCalled()
  })
})

describe('the conversation a notebook holds', () => {
  const said = (body: string): ConversationTurn => ({
    id: body,
    author: 'USER',
    body,
    citations: [],
  })

  it('is read for the reader who opened it, and for the notebook they opened', async () => {
    await openNotebook('aqueducts')

    expect(getConversationInNotebookOwnedByStub).toHaveBeenCalledWith(
      'the-signed-in-user',
      'aqueducts',
    )
  })

  it('is shown in the pane the notebook keeps for it', async () => {
    getConversationInNotebookOwnedByStub.mockResolvedValue([said('Who built them?')])

    document.body.innerHTML = renderToStaticMarkup(await openNotebook())
    const pane = screen.getByRole('region', { name: 'Conversation' })

    expect(within(pane).getByText('Who built them?')).toBeDefined()
  })

  it('is a notebook that is not there when there is none to read, not an empty pane', async () => {
    getConversationInNotebookOwnedByStub.mockResolvedValue(null)

    await expect(openNotebook()).rejects.toThrow('not found')
    expect(notFoundStub).toHaveBeenCalled()
  })

  it('is not looked for at all when the notebook is not the reader’s to open', async () => {
    getNotebookOwnedByStub.mockResolvedValue(null)

    await expect(openNotebook('somebody-elses-notebook')).rejects.toThrow('not found')
    expect(getConversationInNotebookOwnedByStub).not.toHaveBeenCalled()
  })
})

describe('the notebook a reader has open', () => {
  it('can be deleted from the top bar, which names it and is the only thing above the panes', async () => {
    document.body.innerHTML = renderToStaticMarkup(await openNotebook())

    expect(
      screen.getByRole('button', { name: 'Notebook actions for “Roman aqueducts”' }),
    ).toBeDefined()
  })

  it('is the notebook that menu would delete, rather than whichever one was asked for', async () => {
    // Read off the menu rather than off the page: nothing it renders says which notebook it
    // acts on, and the id it was handed is the whole of what a confirmed deletion sends.
    renderToStaticMarkup(await openNotebook())

    expect(deleteNotebookMenuStub).toHaveBeenCalledTimes(1)
    expect(deleteNotebookMenuStub.mock.calls[0][0].notebook).toEqual({
      id: 'aqueducts',
      title: 'Roman aqueducts',
    })
  })
})
