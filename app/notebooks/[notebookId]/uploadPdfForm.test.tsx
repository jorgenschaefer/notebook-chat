// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAXIMUM_UPLOADED_PDF_BYTES } from '@/lib/sources/uploadedPdfSource'
import { addUploadedPdfSourceFromBrowser } from './addUploadedPdfSourceFromBrowser'
import { UploadPdfForm } from './uploadPdfForm'

vi.mock('next/navigation', () => ({ useRouter: vi.fn() }))
vi.mock('./addUploadedPdfSourceFromBrowser', () => ({
  addUploadedPdfSourceFromBrowser: vi.fn(),
}))

const addUploadedPdfSourceFromBrowserStub = vi.mocked(addUploadedPdfSourceFromBrowser)
const refresh = vi.fn()
const added = vi.fn()

/** A file of a declared size, without the bytes: what a file picker hands the form. */
function aFile(name: string, type: string, sizeInBytes = 4_096): File {
  const file = new File(['%PDF-'], name, { type })

  Object.defineProperty(file, 'size', { value: sizeInBytes })

  return file
}

function choose(file: File): void {
  fireEvent.change(screen.getByLabelText('PDF'), { target: { files: [file] } })
}

function upload(file = aFile('aqueducts.pdf', 'application/pdf')): void {
  choose(file)
  fireEvent.click(screen.getByRole('button', { name: 'Add to notebook' }))
}

const renderForm = () => render(<UploadPdfForm notebookId="aqueducts" onAdded={added} />)

beforeEach(() => {
  refresh.mockReset()
  added.mockReset()
  vi.mocked(useRouter).mockReturnValue({ refresh } as unknown as ReturnType<typeof useRouter>)
  addUploadedPdfSourceFromBrowserStub.mockReset()
  addUploadedPdfSourceFromBrowserStub.mockResolvedValue({
    added: true,
    sourceId: 'the-new-source',
  })
})

afterEach(cleanup)

describe('uploading a PDF into a notebook', () => {
  it('uploads the chosen file to the notebook the form was opened on', async () => {
    const file = aFile('aqueducts.pdf', 'application/pdf')
    renderForm()

    upload(file)

    await waitFor(() =>
      expect(addUploadedPdfSourceFromBrowserStub).toHaveBeenCalledWith(
        'aqueducts',
        file,
        expect.any(Function),
      ),
    )
  })

  it('says it is done once the source is added, and shows the notebook it landed in', async () => {
    renderForm()

    upload()

    await waitFor(() => expect(added).toHaveBeenCalled())
    // The list is rendered on the server, so the render made before the source existed goes.
    expect(refresh).toHaveBeenCalled()
  })

  it('shows how far the file has got while it is on its way', async () => {
    let sayItIsHalfway = () => {}
    addUploadedPdfSourceFromBrowserStub.mockImplementation(
      (_notebookId, _file, reportProgress) =>
        new Promise((finish) => {
          sayItIsHalfway = () => reportProgress(42)
          void finish
        }),
    )
    renderForm()

    upload()

    await waitFor(() => expect(addUploadedPdfSourceFromBrowserStub).toHaveBeenCalled())
    sayItIsHalfway()

    await waitFor(() => expect(screen.getByRole('progressbar')).toHaveProperty('value', 42))
  })

  it('is uploaded once however often the button is pressed while it is on its way', async () => {
    addUploadedPdfSourceFromBrowserStub.mockImplementation(() => new Promise(() => {}))
    renderForm()

    upload()
    fireEvent.click(screen.getByRole('button', { name: 'Add to notebook' }))

    await waitFor(() => expect(addUploadedPdfSourceFromBrowserStub).toHaveBeenCalledTimes(1))
  })

  it('shows nothing of the sort before a file is on its way', () => {
    renderForm()

    expect(screen.queryByRole('progressbar')).toBeNull()
  })
})

describe('a file the browser can see is not going to be accepted', () => {
  it('is refused here, before a byte of it is sent anywhere', () => {
    renderForm()

    upload(aFile('archive.zip', 'application/zip'))

    expect(addUploadedPdfSourceFromBrowserStub).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/PDF/)
  })

  it('is refused for being too large, in the words the application would have used', () => {
    renderForm()

    upload(aFile('aqueducts.pdf', 'application/pdf', MAXIMUM_UPLOADED_PDF_BYTES + 1))

    expect(addUploadedPdfSourceFromBrowserStub).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/20 MB/)
  })

  it('is refused when there is no file at all, rather than uploading nothing', () => {
    renderForm()

    fireEvent.click(screen.getByRole('button', { name: 'Add to notebook' }))

    expect(addUploadedPdfSourceFromBrowserStub).not.toHaveBeenCalled()
    // Said as a missing file rather than as a missing title, which is what asking the rule for
    // declared uploads about a file nobody chose would answer.
    expect(screen.getByRole('alert').textContent).toBe('Choose a PDF to add to this notebook.')
  })
})

describe('an upload the application refused', () => {
  beforeEach(() => {
    addUploadedPdfSourceFromBrowserStub.mockResolvedValue({
      added: false,
      message: 'This file is not a PDF.',
    })
  })

  it('is reported in the words the application chose, and the dialog stays open', async () => {
    renderForm()

    upload()

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('This file is not a PDF.'),
    )
    expect(added).not.toHaveBeenCalled()
  })

  it('shows the notebook again, because a refused upload may have left a source behind', async () => {
    renderForm()

    upload()

    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })
})
