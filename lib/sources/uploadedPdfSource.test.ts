import { describe, expect, it } from 'vitest'
import {
  blobPathnameForSource,
  MAXIMUM_UPLOADED_PDF_BYTES,
  PDF_MAGIC_NUMBER_LENGTH,
  readUploadedPdfDeclaration,
  startWithThePdfMagicNumber,
} from './uploadedPdfSource'

const declaring = (declared: Record<string, unknown>) =>
  readUploadedPdfDeclaration({
    filename: 'aqueducts.pdf',
    sizeInBytes: 1024,
    contentType: 'application/pdf',
    ...declared,
  })

describe('a declared PDF upload', () => {
  it('is accepted under the filename it was declared with', () => {
    expect(declaring({})).toEqual({ accepted: true, filename: 'aqueducts.pdf' })
  })

  it('is refused when it declares more bytes than an upload may carry', () => {
    const refusal = declaring({ sizeInBytes: MAXIMUM_UPLOADED_PDF_BYTES + 1 })

    expect(refusal).toMatchObject({ accepted: false })
    expect(refusal.accepted === false && refusal.message).toMatch(/20 MB/)
  })

  it('is accepted at exactly the size an upload may carry, which is not over it', () => {
    expect(declaring({ sizeInBytes: MAXIMUM_UPLOADED_PDF_BYTES })).toMatchObject({ accepted: true })
  })

  it.each([
    ['no size at all', undefined],
    ['a size of nothing', 0],
    ['a size below nothing', -1],
    ['a size that is not whole', 1.5],
    ['a size that is not a number', '4096'],
  ])('is refused for declaring %s, and not as a file that is too large', (_, sizeInBytes) => {
    const refusal = declaring({ sizeInBytes })

    expect(refusal).toMatchObject({ accepted: false })
    expect(refusal.accepted === false && refusal.message).toBe(
      'This file is empty, or its size could not be read.',
    )
  })

  it('is refused when it declares a content type that is not a PDF', () => {
    const refusal = declaring({ contentType: 'image/png' })

    expect(refusal).toMatchObject({ accepted: false })
    expect(refusal.accepted === false && refusal.message).toMatch(/PDF/)
  })
})

describe('the leading bytes of a stored upload', () => {
  const leading = (start: string) =>
    new Uint8Array(Buffer.from(start, 'latin1').subarray(0, PDF_MAGIC_NUMBER_LENGTH))

  it('are a PDF when they are the magic number every PDF opens with', () => {
    expect(startWithThePdfMagicNumber(leading('%PDF-1.7'))).toBe(true)
  })

  it('are not a PDF when they are something else that was named like one', () => {
    expect(startWithThePdfMagicNumber(leading('PK a zip file'))).toBe(false)
  })

  it('are not a PDF when there are too few of them to tell, as an empty object has', () => {
    expect(startWithThePdfMagicNumber(new Uint8Array())).toBe(false)
  })
})

describe('the pathname a source’s uploaded PDF is stored at', () => {
  it('is derived from the source’s own id, which nothing else names', () => {
    expect(blobPathnameForSource('the-source')).toBe('sources/the-source.pdf')
  })
})
