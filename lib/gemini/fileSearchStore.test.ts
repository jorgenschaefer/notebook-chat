import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createFileSearchStore,
  findDocumentsDisplayedAs,
  uploadDocumentToFileSearchStore,
} from './fileSearchStore'
import { geminiClient } from './geminiClient'

vi.mock('./geminiClient', () => ({ geminiClient: vi.fn() }))

const create = vi.fn()
const list = vi.fn()
const upload = vi.fn()

/** Enough of the client for the two calls that read something back and decide what it meant. */
function pretendGeminiAnswers(): void {
  vi.mocked(geminiClient).mockReturnValue({
    fileSearchStores: { create, documents: { list }, uploadToFileSearchStore: upload },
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
