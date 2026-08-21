// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { redirect } from 'next/navigation'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserId } from '@/lib/auth/currentUser'
import { getNotebooksOwnedBy, type ListedNotebook } from '@/lib/notebooks/notebookStore'
import NotebooksPage from './page'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserId: vi.fn() }))
vi.mock('@/lib/notebooks/notebookStore', () => ({ getNotebooksOwnedBy: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('redirected')
  }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

const getCurrentUserIdStub = vi.mocked(getCurrentUserId)
const getNotebooksOwnedByStub = vi.mocked(getNotebooksOwnedBy)
const redirectStub = vi.mocked(redirect)

function notebook(id: string, title: string, sourceCount = 0): ListedNotebook {
  return { id, title, sourceCount }
}

async function renderNotebooksPage(): Promise<string> {
  const markup = renderToStaticMarkup(await NotebooksPage())
  document.body.innerHTML = markup

  return markup
}

beforeEach(() => {
  getCurrentUserIdStub.mockReset()
  getCurrentUserIdStub.mockResolvedValue('the-signed-in-user')
  getNotebooksOwnedByStub.mockReset()
  getNotebooksOwnedByStub.mockResolvedValue([])
  redirectStub.mockClear()
})

describe('the notebook list', () => {
  it('sends a visitor who is not signed in to the sign-in page', async () => {
    getCurrentUserIdStub.mockResolvedValue(null)

    await expect(NotebooksPage()).rejects.toThrow('redirected')
    expect(redirectStub).toHaveBeenCalledWith('/sign-in')
    expect(getNotebooksOwnedByStub).not.toHaveBeenCalled()
  })

  it('asks for the notebooks of whoever the session names, and nobody else', async () => {
    await renderNotebooksPage()

    expect(getNotebooksOwnedByStub).toHaveBeenCalledWith('the-signed-in-user')
  })

  it('shows each notebook by its title, on a card that opens it', async () => {
    getNotebooksOwnedByStub.mockResolvedValue([
      notebook('aqueducts', 'Roman aqueducts'),
      notebook('roads', 'Roman roads'),
    ])

    const markup = await renderNotebooksPage()

    expect(markup).toContain('Roman aqueducts')
    expect(markup).toContain('href="/notebooks/aqueducts"')
    expect(markup).toContain('Roman roads')
    expect(markup).toContain('href="/notebooks/roads"')
  })

  it('shows how much is in each notebook, which is what a card has to say about it', async () => {
    getNotebooksOwnedByStub.mockResolvedValue([
      notebook('aqueducts', 'Roman aqueducts', 3),
      notebook('roads', 'Roman roads', 1),
      notebook('walls', 'Roman walls', 0),
    ])

    await renderNotebooksPage()

    const cardFor = (title: string) =>
      screen.getByRole('link', { name: new RegExp(title) }).textContent

    expect(cardFor('Roman aqueducts')).toContain('3 sources')
    expect(cardFor('Roman roads')).toContain('1 source')
    expect(cardFor('Roman walls')).toContain('No sources yet')
  })

  it('says whose list it is', async () => {
    expect(await renderNotebooksPage()).toContain('Your notebooks')
  })

  it('offers the signed-in user a way back out', async () => {
    expect(await renderNotebooksPage()).toContain('Sign out')
  })
})

describe('a notebook list with nothing on it', () => {
  it('says what a notebook is for, which a heading over an empty grid would not', async () => {
    const markup = await renderNotebooksPage()

    expect(markup).toContain('A notebook gathers the sources you want to ask questions about')
  })

  it('offers to create the first one from inside that same invitation', async () => {
    await renderNotebooksPage()

    // Inside it, not merely somewhere on the page: an invitation that explains notebooks and
    // then leaves the reader to find the form elsewhere is not an invitation.
    const invitation = screen
      .getByText(/A notebook gathers the sources you want to ask questions about/)
      .closest('div')

    expect(invitation).not.toBeNull()
    expect(within(invitation as HTMLElement).getByRole('button', { name: 'Create notebook' })).
      toBeDefined()
  })
})

describe('a notebook list with notebooks on it', () => {
  beforeEach(() => {
    getNotebooksOwnedByStub.mockResolvedValue([notebook('aqueducts', 'Roman aqueducts')])
  })

  it('leaves out the explanation the reader has plainly outgrown', async () => {
    const markup = await renderNotebooksPage()

    expect(markup).not.toContain('A notebook gathers the sources you want to ask questions about')
  })

  it('still offers to create another', async () => {
    expect(await renderNotebooksPage()).toContain('Create notebook')
  })
})
