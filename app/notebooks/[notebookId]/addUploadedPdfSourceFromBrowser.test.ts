import { upload } from '@vercel/blob/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addUploadedPdfSourceFromBrowser } from './addUploadedPdfSourceFromBrowser'

vi.mock('@vercel/blob/client', () => ({ upload: vi.fn() }))

const uploadStub = vi.mocked(upload)
const fetchStub = vi.fn()

const aPdf = () =>
  new File(['%PDF-1.7 the arches'], 'aqueducts.pdf', { type: 'application/pdf' })

const uploadFrom = (
  notebookId = 'aqueducts',
  file = aPdf(),
  watching: (percentage: number) => void = () => {},
) => addUploadedPdfSourceFromBrowser(notebookId, file, watching)

/** What each call the handshake makes is answered with, in the order they are made. */
function answering(...answers: [number, unknown][]): void {
  for (const [status, body] of answers) {
    fetchStub.mockResolvedValueOnce(
      new Response(body === null ? null : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    )
  }
}

const theUploadWorks = () => answering([201, { sourceId: 'the-new-source' }], [202, null])

beforeEach(() => {
  fetchStub.mockReset()
  vi.stubGlobal('fetch', fetchStub)
  uploadStub.mockReset()
  uploadStub.mockResolvedValue({} as Awaited<ReturnType<typeof upload>>)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('uploading a PDF from the browser', () => {
  it('creates the source first, declaring what the file says it is', async () => {
    theUploadWorks()

    await uploadFrom()

    expect(fetchStub.mock.calls[0]).toEqual([
      '/api/notebooks/aqueducts/sources/uploads',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          filename: 'aqueducts.pdf',
          sizeInBytes: 19,
          contentType: 'application/pdf',
        }),
      },
    ])
  })

  it('escapes the notebook id, which arrives from a route segment rather than from us', async () => {
    theUploadWorks()

    await uploadFrom('a notebook/../elsewhere')

    expect(fetchStub.mock.calls[0][0]).toBe(
      '/api/notebooks/a%20notebook%2F..%2Felsewhere/sources/uploads',
    )
  })

  it('sends the file itself to the store, under the pathname the new source’s id derives', async () => {
    theUploadWorks()
    const file = aPdf()

    await uploadFrom('aqueducts', file)

    expect(uploadStub).toHaveBeenCalledWith(
      'sources/the-new-source.pdf',
      file,
      expect.objectContaining({
        // Private, because the store holds documents their owner alone may read: a public object
        // is reachable by anyone holding its URL, which is outside every boundary this has.
        access: 'private',
        handleUploadUrl: '/api/sources/uploads/token',
        clientPayload: 'the-new-source',
        contentType: 'application/pdf',
      }),
    )
  })

  it('says how far the file has got as it goes, which is all there is to watch', async () => {
    theUploadWorks()
    const seen: number[] = []
    uploadStub.mockImplementation(async (_pathname, _body, options) => {
      options.onUploadProgress?.({ loaded: 5, total: 10, percentage: 50 })
      options.onUploadProgress?.({ loaded: 10, total: 10, percentage: 100 })

      return {} as Awaited<ReturnType<typeof upload>>
    })

    await uploadFrom('aqueducts', aPdf(), (percentage: number) => seen.push(percentage))

    expect(seen).toEqual([50, 100])
  })

  it('tells the application the file has landed, on the source it was stored against', async () => {
    theUploadWorks()

    await uploadFrom()

    expect(fetchStub.mock.calls[1]).toEqual([
      '/api/sources/the-new-source/uploaded',
      { method: 'POST' },
    ])
  })

  it('reports the source that was added once the file has landed', async () => {
    theUploadWorks()

    await expect(uploadFrom()).resolves.toEqual({ added: true, sourceId: 'the-new-source' })
  })
})

describe('a PDF upload the application refused', () => {
  it('is reported in the words the application chose when the source is refused', async () => {
    answering([409, { message: 'A notebook holds at most 20 sources.' }])

    await expect(uploadFrom()).resolves.toEqual({
      added: false,
      message: 'A notebook holds at most 20 sources.',
    })
    expect(uploadStub).not.toHaveBeenCalled()
  })

  it('is reported in those words when the file that landed turns out not to be a PDF', async () => {
    answering([201, { sourceId: 'the-new-source' }], [400, { message: 'This file is not a PDF.' }])

    await expect(uploadFrom()).resolves.toEqual({
      added: false,
      message: 'This file is not a PDF.',
    })
  })
})

describe('a PDF upload that never reached the store', () => {
  it('is reported as something to try again, and nothing is said to have landed', async () => {
    answering([201, { sourceId: 'the-new-source' }])
    uploadStub.mockRejectedValue(new Error('the store said no'))

    await expect(uploadFrom()).resolves.toEqual({
      added: false,
      message: 'The file could not be uploaded. Try again in a moment.',
    })
    expect(fetchStub).toHaveBeenCalledTimes(1)
  })
})

describe('a PDF upload nothing answered about', () => {
  it.each([
    ['the request never arrived', () => fetchStub.mockRejectedValue(new Error('offline'))],
    [
      'something answered that was not the application',
      () => answering([502, 'a gateway said no']),
    ],
    ['the answer carried no source and no reason', () => answering([201, {}])],
  ])('is reported as something to try again: %s', async (_case, answer) => {
    answer()

    await expect(uploadFrom()).resolves.toEqual({
      added: false,
      message: 'The source could not be added. Try again in a moment.',
    })
  })
})
