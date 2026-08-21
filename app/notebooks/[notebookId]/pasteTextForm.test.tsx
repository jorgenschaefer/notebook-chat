// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPastedTextSourceFromBrowser } from './addPastedTextSourceFromBrowser'
import { PasteTextForm } from './pasteTextForm'

vi.mock('next/navigation', () => ({ useRouter: vi.fn() }))
vi.mock('./addPastedTextSourceFromBrowser', () => ({ addPastedTextSourceFromBrowser: vi.fn() }))

const addPastedTextSourceFromBrowserStub = vi.mocked(addPastedTextSourceFromBrowser)
const refresh = vi.fn()
const added = vi.fn()

function paste({ title = 'Aqueduct maintenance', body = 'The arches were laid in courses.' } = {}) {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: title } })
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: body } })
  fireEvent.click(screen.getByRole('button', { name: 'Add to notebook' }))
}

const renderForm = () => render(<PasteTextForm notebookId="aqueducts" onAdded={added} />)

beforeEach(() => {
  refresh.mockReset()
  added.mockReset()
  vi.mocked(useRouter).mockReturnValue({ refresh } as unknown as ReturnType<typeof useRouter>)
  addPastedTextSourceFromBrowserStub.mockReset()
  addPastedTextSourceFromBrowserStub.mockResolvedValue({ added: true, sourceId: 'the-new-source' })
})

afterEach(cleanup)

describe('pasting text into a notebook', () => {
  it('adds it to the notebook the form was opened on', async () => {
    renderForm()

    paste()

    await waitFor(() =>
      expect(addPastedTextSourceFromBrowserStub).toHaveBeenCalledWith('aqueducts', {
        title: 'Aqueduct maintenance',
        body: 'The arches were laid in courses.',
      }),
    )
  })

  it('says it is done once the source is added, and shows the notebook it landed in', async () => {
    renderForm()

    paste()

    await waitFor(() => expect(added).toHaveBeenCalled())
    // The list is rendered on the server, so the render made before the source existed goes.
    expect(refresh).toHaveBeenCalled()
  })

  it('empties itself, so the next paste does not start on top of the last one', async () => {
    renderForm()

    paste()

    await waitFor(() => expect(added).toHaveBeenCalled())
    expect(screen.getByLabelText<HTMLTextAreaElement>('Text').value).toBe('')
  })
})

describe('pasting nothing into a notebook', () => {
  it.each([
    ['no text at all', { body: '   ' }, 'Paste the text you want to ask questions about.'],
    ['no title', { title: '  ' }, 'Give the source a title.'],
  ])('is answered here rather than by a round trip: %s', async (_case, typed, refusal) => {
    renderForm()

    paste(typed)

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', refusal)
    // The same rule the route applies, applied here first, so nothing is sent that cannot land.
    expect(addPastedTextSourceFromBrowserStub).not.toHaveBeenCalled()
  })
})

describe('a paste already on its way', () => {
  it('cannot be sent a second time by pressing the button again', async () => {
    let arrive: (outcome: { added: true; sourceId: string }) => void = () => {}
    addPastedTextSourceFromBrowserStub.mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve
      }),
    )
    renderForm()

    paste()

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Add to notebook' })).toHaveProperty(
        'disabled',
        true,
      ),
    )

    paste()

    expect(addPastedTextSourceFromBrowserStub).toHaveBeenCalledTimes(1)
    arrive({ added: true, sourceId: 'the-new-source' })
  })
})

describe('a paste the application refused', () => {
  beforeEach(() => {
    addPastedTextSourceFromBrowserStub.mockResolvedValue({
      added: false,
      message: 'A notebook holds at most 20 sources.',
    })
  })

  it('shows the refusal where the reader is looking, and stays open', async () => {
    renderForm()

    paste()

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'A notebook holds at most 20 sources.',
    )
    expect(added).not.toHaveBeenCalled()
  })

  it('leaves what was typed alone, so it does not have to be typed again', async () => {
    renderForm()

    paste()

    await screen.findByRole('alert')
    expect(screen.getByLabelText<HTMLTextAreaElement>('Text').value).toBe(
      'The arches were laid in courses.',
    )
  })

  it('can be tried again, rather than leaving the button spent', async () => {
    renderForm()

    paste()

    await screen.findByRole('alert')
    expect(screen.getByRole('button', { name: 'Add to notebook' })).not.toHaveProperty('disabled', true)
  })
})
