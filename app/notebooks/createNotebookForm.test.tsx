// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CreateNotebookForm } from './createNotebookForm'
import { createNotebookFromBrowser } from './createNotebookFromBrowser'

vi.mock('next/navigation', () => ({ useRouter: vi.fn() }))
vi.mock('./createNotebookFromBrowser', () => ({ createNotebookFromBrowser: vi.fn() }))

const createNotebookFromBrowserStub = vi.mocked(createNotebookFromBrowser)
const push = vi.fn()
const refresh = vi.fn()

function submitTitle(title: string): void {
  fireEvent.change(screen.getByLabelText('Notebook title'), { target: { value: title } })
  fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }))
}

beforeEach(() => {
  push.mockReset()
  refresh.mockReset()
  vi.mocked(useRouter).mockReturnValue({ push, refresh } as unknown as ReturnType<typeof useRouter>)
  createNotebookFromBrowserStub.mockReset()
  createNotebookFromBrowserStub.mockResolvedValue({ created: true, notebookId: 'the-new-notebook' })
})

afterEach(cleanup)

describe('creating a notebook', () => {
  it('asks for one under the title that was typed', async () => {
    render(<CreateNotebookForm />)

    submitTitle('Roman aqueducts')

    await waitFor(() =>
      expect(createNotebookFromBrowserStub).toHaveBeenCalledWith('Roman aqueducts'),
    )
  })

  it('lands whoever created it on the notebook itself', async () => {
    render(<CreateNotebookForm />)

    submitTitle('Roman aqueducts')

    // Written out rather than derived the way the form derives it: this and the card's link are
    // where a notebook's page moving has to be noticed, and a test that builds its expectation
    // the same way the code does cannot fail when the code moves.
    await waitFor(() => expect(push).toHaveBeenCalledWith('/notebooks/the-new-notebook'))
    // The notebook is rendered on the server for whoever the cookie names, so the cached render
    // of the list this navigates away from has to be dropped along with it.
    expect(refresh).toHaveBeenCalled()
  })
})

describe('creating a notebook under a title that is no title', () => {
  it('says so beside the field rather than sending it, since the answer is already known', async () => {
    render(<CreateNotebookForm />)

    submitTitle('   ')

    expect((await screen.findByRole('alert')).textContent).toBe('Give the notebook a title.')
    expect(createNotebookFromBrowserStub).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('says so without sending a title longer than a title may be, either', async () => {
    render(<CreateNotebookForm />)

    submitTitle('a'.repeat(121))

    expect((await screen.findByRole('alert')).textContent).toBe(
      'A notebook title is at most 120 characters.',
    )
    expect(createNotebookFromBrowserStub).not.toHaveBeenCalled()
  })
})

describe('a notebook the route refuses to create', () => {
  beforeEach(() => {
    createNotebookFromBrowserStub.mockResolvedValue({
      created: false,
      message: 'The notebook could not be created. Try again in a moment.',
    })
  })

  it('leaves the reader on the form, told what the route said', async () => {
    render(<CreateNotebookForm />)

    submitTitle('Roman aqueducts')

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The notebook could not be created. Try again in a moment.',
    )
    expect(createNotebookFromBrowserStub).toHaveBeenCalledWith('Roman aqueducts')
    expect(push).not.toHaveBeenCalled()
  })

  it('lets them try again, rather than leaving the button spent', async () => {
    render(<CreateNotebookForm />)

    submitTitle('Roman aqueducts')
    await screen.findByRole('alert')

    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Create notebook' }).disabled,
    ).toBe(false)
  })
})

describe('a notebook being created', () => {
  it('shows that it is under way, so nobody asks for a second one', async () => {
    createNotebookFromBrowserStub.mockReturnValue(new Promise(() => undefined))
    render(<CreateNotebookForm />)

    submitTitle('Roman aqueducts')

    await waitFor(() =>
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Create notebook' }).disabled,
      ).toBe(true),
    )
  })
})
