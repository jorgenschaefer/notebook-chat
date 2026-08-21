import { ApiError } from '@google/genai'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createFileSearchStore,
  deleteFileSearchStore,
  findDocumentsDisplayedAs,
  uploadDocumentToFileSearchStore,
} from './fileSearchStore'
import { geminiClient } from './geminiClient'

vi.mock('./geminiClient', () => ({ geminiClient: vi.fn() }))

const create = vi.fn()
const deleteStore = vi.fn()
const list = vi.fn()
const upload = vi.fn()

/** Enough of the client for the two calls that read something back and decide what it meant. */
function pretendGeminiAnswers(): void {
  vi.mocked(geminiClient).mockReturnValue({
    fileSearchStores: {
      create,
      delete: deleteStore,
      documents: { list },
      uploadToFileSearchStore: upload,
    },
  } as unknown as ReturnType<typeof geminiClient>)
}

/** The documents call answers with a pager, which is walked rather than indexed into. */
const aPageOf = (documents: unknown[]) => ({
  async *[Symbol.asyncIterator]() {
    yield* documents
  },
})

beforeEach(() => {
  create.mockReset()
  deleteStore.mockReset()
  list.mockReset()
  upload.mockReset()
  vi.mocked(geminiClient).mockReset()
  pretendGeminiAnswers()
})

describe('a store the application asked for', () => {
  it('is answered with the name Gemini gave it, which the caller could not have known', async () => {
    create.mockResolvedValue({ name: 'fileSearchStores/aqueducts-123' })

    await expect(createFileSearchStore('aqueducts')).resolves.toBe('fileSearchStores/aqueducts-123')
  })

  it('is a failure when it comes back nameless, since a store nothing can name is no store', async () => {
    create.mockResolvedValue({})

    await expect(createFileSearchStore('aqueducts')).rejects.toThrow(/named it nothing/i)
  })
})

describe('a store the application asked to be rid of', () => {
  it('is removed along with everything indexed in it, rather than emptied first', async () => {
    await deleteFileSearchStore('fileSearchStores/aqueducts-123')

    expect(deleteStore).toHaveBeenCalledWith({
      name: 'fileSearchStores/aqueducts-123',
      config: { force: true },
    })
  })

  it('counts as gone when it is not there, that being the state that was asked for', async () => {
    // The answer to a deletion can go missing after the store has taken it: the notebook still
    // names a store that is no longer there, and the reader asks again. A refusal here would
    // fail that second attempt on its first step, leaving a notebook nobody could ever delete.
    deleteStore.mockRejectedValue(new ApiError({ message: 'store not found', status: 404 }))

    await expect(deleteFileSearchStore('fileSearchStores/aqueducts-123')).resolves.toBeUndefined()
  })

  it('is a failure on anything else, which is a store still holding what it held', async () => {
    deleteStore.mockRejectedValue(new ApiError({ message: 'try later', status: 503 }))

    await expect(deleteFileSearchStore('fileSearchStores/aqueducts-123')).rejects.toThrow(
      /try later/,
    )
  })

  it('is a failure, too, when the refusal was never the store’s to give', async () => {
    deleteStore.mockRejectedValue(new Error('the connection went'))

    await expect(deleteFileSearchStore('fileSearchStores/aqueducts-123')).rejects.toThrow(
      /the connection went/,
    )
  })
})

describe('the documents in a store answering to one display name', () => {
  it('are the ones displayed as that, and not the rest of what the store holds', async () => {
    list.mockReturnValue(
      aPageOf([
        { name: 'documents/one', displayName: 'src-1', state: 'STATE_ACTIVE' },
        { name: 'documents/two', displayName: 'src-2', state: 'STATE_ACTIVE' },
        { name: 'documents/three', displayName: 'src-1', state: 'STATE_PENDING' },
      ]),
    )

    await expect(findDocumentsDisplayedAs('fileSearchStores/aqueducts-123', 'src-1')).resolves.toEqual(
      [
        { name: 'documents/one', state: 'STATE_ACTIVE' },
        { name: 'documents/three', state: 'STATE_PENDING' },
      ],
    )
  })

  it('are looked for in the store that was named, and nowhere else', async () => {
    list.mockReturnValue(aPageOf([]))

    await findDocumentsDisplayedAs('fileSearchStores/aqueducts-123', 'src-1')

    expect(list).toHaveBeenCalledWith({ parent: 'fileSearchStores/aqueducts-123' })
  })

  it('leave out one with no name of its own, which nothing could be done with anyway', async () => {
    list.mockReturnValue(aPageOf([{ displayName: 'src-1', state: 'STATE_ACTIVE' }]))

    await expect(
      findDocumentsDisplayedAs('fileSearchStores/aqueducts-123', 'src-1'),
    ).resolves.toEqual([])
  })

  it('count a document saying nothing about its state as one still being worked on', async () => {
    list.mockReturnValue(aPageOf([{ name: 'documents/one', displayName: 'src-1' }]))

    // Anything short of active is waited on or given up on, never answered with - so the safe
    // reading of silence is that the store has not finished, not that it has.
    await expect(
      findDocumentsDisplayedAs('fileSearchStores/aqueducts-123', 'src-1'),
    ).resolves.toEqual([{ name: 'documents/one', state: 'STATE_UNSPECIFIED' }])
  })
})

describe('a document handed to a store to index', () => {
  it('is given the display name it arrived with, which is the only handle a citation carries', async () => {
    await uploadDocumentToFileSearchStore('fileSearchStores/aqueducts-123', {
      displayName: 'src-1',
      contents: new Blob(['The arches were laid in courses.'], { type: 'text/plain' }),
    })

    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({
        fileSearchStoreName: 'fileSearchStores/aqueducts-123',
        config: expect.objectContaining({ displayName: 'src-1' }),
      }),
    )
  })

  it('is sent as what it is, so the store reads a paste as text rather than as bytes', async () => {
    await uploadDocumentToFileSearchStore('fileSearchStores/aqueducts-123', {
      displayName: 'src-1',
      contents: new Blob(['The arches were laid in courses.'], { type: 'text/plain' }),
    })

    const [sent] = upload.mock.calls[0] as [{ file: Blob; config: { mimeType: string } }]

    expect(sent.config.mimeType).toBe('text/plain')
    await expect(sent.file.text()).resolves.toBe('The arches were laid in courses.')
  })
})
