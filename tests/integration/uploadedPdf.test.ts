import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as declareUpload } from '@/app/api/notebooks/[notebookId]/sources/uploads/route'
import { issueSession } from '@/lib/auth/session'
import { deleteStoredPdf, readLeadingBytesOfStoredPdf } from '@/lib/blob/uploadedPdfStore'
import { publishSourceForIngestion } from '@/lib/ingestion/ingestionQueue'
import {
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  getSourcesInNotebookOwnedBy,
  getSourceToIngestOwnedBy,
} from '@/lib/notebooks/notebookStore'
import { receiveUploadedPdf } from '@/lib/sources/receiveUploadedPdf'
import {
  blobPathnameForSource,
  MAXIMUM_UPLOADED_PDF_BYTES,
} from '@/lib/sources/uploadedPdfSource'
import { createTestAccount, removeTestAccounts } from './testAccounts'

vi.mock('@/lib/blob/uploadedPdfStore', () => ({
  readLeadingBytesOfStoredPdf: vi.fn(),
  deleteStoredPdf: vi.fn(),
}))
vi.mock('@/lib/ingestion/ingestionQueue', () => ({ publishSourceForIngestion: vi.fn() }))

const readLeadingBytesOfStoredPdfStub = vi.mocked(readLeadingBytesOfStoredPdf)
const deleteStoredPdfStub = vi.mocked(deleteStoredPdf)
const publishSourceForIngestionStub = vi.mocked(publishSourceForIngestion)

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@uploaded-pdf-test.invalid'

const leadingBytesOf = (start: string) => new Uint8Array(Buffer.from(start, 'latin1'))

let owner = ''
let notebookId = ''
let sourceId = ''

async function addPdf(ownerId = owner, toNotebook = notebookId): Promise<string> {
  const creation = await createSourceInNotebookOwnedBy(ownerId, toNotebook, {
    title: 'aqueducts.pdf',
    kind: 'PDF',
  })

  if (!creation.created) throw new Error(`the source was refused: ${creation.refusal}`)

  return creation.source.id
}

const theSource = () => getSourceToIngestOwnedBy(owner, sourceId)

beforeEach(async () => {
  readLeadingBytesOfStoredPdfStub.mockReset()
  readLeadingBytesOfStoredPdfStub.mockResolvedValue(leadingBytesOf('%PDF-'))
  deleteStoredPdfStub.mockReset()
  publishSourceForIngestionStub.mockReset()

  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  notebookId = (await createNotebookOwnedBy(owner, 'Roman aqueducts')).id
  sourceId = await addPdf()
})

afterEach(async () => {
  await removeTestAccounts(testDomain)
})

describe('an upload declared as more than a PDF may be, or as something else entirely', () => {
  const declare = async (declared: Record<string, unknown>): Promise<Response> =>
    declareUpload(
      new NextRequest(
        `https://notebooklm.example/api/notebooks/${notebookId}/sources/uploads`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: `session=${encodeURIComponent(await issueSession(owner))}`,
          },
          body: JSON.stringify({
            filename: 'aqueducts.pdf',
            sizeInBytes: 4_096,
            contentType: 'application/pdf',
            ...declared,
          }),
        },
      ),
      { params: Promise.resolve({ notebookId }) },
    )

  it('is created, without which the refusals below could be a route that creates nothing', async () => {
    expect((await declare({})).status).toBe(201)
    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toHaveLength(2)
  })

  it.each([
    ['more bytes than an upload may carry', { sizeInBytes: MAXIMUM_UPLOADED_PDF_BYTES + 1 }],
    ['a content type that is not a PDF', { contentType: 'application/zip' }],
  ])('is refused for declaring %s, and no source is written for it', async (_, declared) => {
    // The source the setup added is what the notebook holds; the point is that it still holds
    // only that one, because a row created here is a row an upload token could be minted for.
    const heldBefore = await getSourcesInNotebookOwnedBy(owner, notebookId)

    expect((await declare(declared)).status).toBe(400)
    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toEqual(heldBefore)
  })
})

describe('an upload its owner says has landed', () => {
  it('is read where the source’s own id says it was stored, and no further than it must be', async () => {
    await receiveUploadedPdf(owner, sourceId)

    expect(readLeadingBytesOfStoredPdfStub).toHaveBeenCalledWith(
      blobPathnameForSource(sourceId),
      5,
    )
  })

  it('is handed to the queue to be indexed, under the source id and its owner', async () => {
    expect(await receiveUploadedPdf(owner, sourceId)).toEqual({ outcome: 'received' })
    expect(publishSourceForIngestionStub).toHaveBeenCalledWith({ ownerId: owner, sourceId })
  })

  it('leaves the source waiting for a delivery nobody has attempted yet', async () => {
    await receiveUploadedPdf(owner, sourceId)

    expect(await theSource()).toMatchObject({ status: 'PENDING' })
  })

  it('is kept, because the bytes it starts with are the ones a PDF starts with', async () => {
    await receiveUploadedPdf(owner, sourceId)

    expect(deleteStoredPdfStub).not.toHaveBeenCalled()
  })
})

describe('an upload that was named a PDF but does not start like one', () => {
  beforeEach(() => {
    readLeadingBytesOfStoredPdfStub.mockResolvedValue(leadingBytesOf('PKa'))
  })

  it('is never handed to the queue, so no byte of it reaches the search index', async () => {
    await receiveUploadedPdf(owner, sourceId)

    expect(publishSourceForIngestionStub).not.toHaveBeenCalled()
  })

  it('is deleted from storage, so the bytes that were refused are not kept either', async () => {
    await receiveUploadedPdf(owner, sourceId)

    expect(deleteStoredPdfStub).toHaveBeenCalledWith(blobPathnameForSource(sourceId))
  })

  it('is not written off while the file it was refused for is still stored', async () => {
    deleteStoredPdfStub.mockRejectedValue(new Error('the store would not let go of it'))

    // The order is the point: a source recorded as failed while its object is still there is the
    // one outcome nothing afterwards would notice, so the deletion goes first and its failure
    // stops the writing rather than being written past.
    await expect(receiveUploadedPdf(owner, sourceId)).rejects.toThrow()
    expect(await theSource()).toMatchObject({ status: 'PENDING', errorMessage: null })
  })

  it('leaves the source failed, saying what was wrong with the file', async () => {
    const reception = await receiveUploadedPdf(owner, sourceId)

    expect(reception).toEqual({ outcome: 'refused', message: 'This file is not a PDF.' })
    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toMatchObject([
      { status: 'FAILED', errorMessage: 'This file is not a PDF.' },
    ])
  })
})

describe('an upload that never arrived, though its owner said it had', () => {
  it.each([
    ['nothing is stored at its pathname', null],
    ['what is stored has no bytes in it', new Uint8Array()],
  ])('is said not to have finished when %s, rather than blamed for what it is', async (_, read) => {
    readLeadingBytesOfStoredPdfStub.mockResolvedValue(read)

    expect(await receiveUploadedPdf(owner, sourceId)).toEqual({
      outcome: 'refused',
      message: 'This file did not finish uploading.',
    })
  })

  beforeEach(() => {
    readLeadingBytesOfStoredPdfStub.mockResolvedValue(null)
  })

  it('leaves the source failed, saying that rather than blaming the file', async () => {
    const reception = await receiveUploadedPdf(owner, sourceId)

    expect(reception).toEqual({
      outcome: 'refused',
      message: 'This file did not finish uploading.',
    })
    expect(await theSource()).toMatchObject({
      status: 'FAILED',
      errorMessage: 'This file did not finish uploading.',
    })
    expect(publishSourceForIngestionStub).not.toHaveBeenCalled()
  })
})

describe('an upload nobody is waiting for', () => {
  it('is not read, published or deleted when the source belongs to somebody else', async () => {
    const anotherUser = await createTestAccount('another-user', testDomain)

    expect(await receiveUploadedPdf(anotherUser, sourceId)).toEqual({ outcome: 'noSuchSource' })
    expect(readLeadingBytesOfStoredPdfStub).not.toHaveBeenCalled()
    expect(publishSourceForIngestionStub).not.toHaveBeenCalled()
    expect(deleteStoredPdfStub).not.toHaveBeenCalled()
  })

  it('is not judged a second time once the file it was for has already been refused', async () => {
    readLeadingBytesOfStoredPdfStub.mockResolvedValue(leadingBytesOf('PKa'))
    await receiveUploadedPdf(owner, sourceId)
    deleteStoredPdfStub.mockClear()

    expect(await receiveUploadedPdf(owner, sourceId)).toEqual({ outcome: 'noSuchSource' })
    expect(deleteStoredPdfStub).not.toHaveBeenCalled()
  })
})

describe('an upload notified twice, as a browser repeating its last call would', () => {
  it('is published under the one source id, which is the key the queue delivers once for', async () => {
    await receiveUploadedPdf(owner, sourceId)
    await receiveUploadedPdf(owner, sourceId)

    // Said twice and delivered once: the source stays `PENDING` until a delivery is attempted,
    // so nothing here can tell the second telling from the first, and nothing has to.
    expect(publishSourceForIngestionStub.mock.calls).toEqual([
      [{ ownerId: owner, sourceId }],
      [{ ownerId: owner, sourceId }],
    ])
  })
})
