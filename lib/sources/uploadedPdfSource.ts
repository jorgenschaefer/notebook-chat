/**
 * @file What an uploaded PDF has to be, on both sides of the moment it lands.
 *
 * Before it lands there is only what the browser says about it - a filename, a size, a type -
 * and both ends judge that, because a declaration is all there is to go on beforehand. After it
 * lands there are the bytes themselves, and the one thing they can be asked is whether they
 * begin the way every PDF begins. The two halves are one rule with one gap in the middle, so
 * they are written down together rather than a file apart.
 */
import { readTitle } from '@/lib/titles/title'

/**
 * The largest PDF an upload may carry. Twenty of them fill a notebook, which is the share of the
 * search index one notebook is allowed, and the number is stated in the refusal so that a reader
 * turned away learns what would have been accepted.
 */
export const MAXIMUM_UPLOADED_PDF_BYTES = 20 * 1024 * 1024

/** The one media type this product takes: no DOCX, no Markdown, no plain text pretending. */
export const UPLOADED_PDF_CONTENT_TYPE = 'application/pdf'

/** What a browser declares about the file it is about to send, before it sends any of it. */
export interface UploadedPdfDeclaration {
  filename: unknown
  sizeInBytes: unknown
  contentType: unknown
}

export type UploadedPdfDeclarationReading =
  | { accepted: true; filename: string }
  | { accepted: false; message: string }

/**
 * What a declared upload may become: the filename the source will be titled by, or the reason
 * the file is not going to be sent at all.
 *
 * Takes `unknown` because both ends call it: the browser hands it what the file picker reported,
 * and the route hands it a parsed request body, which carries these three fields only if the
 * caller felt like sending them. Neither end trusts the other's reading - the browser's spares
 * the reader an upload that was never going to be kept, and the route's is the one that counts.
 *
 * The filename is bounded exactly as any other title is, and refused rather than shortened, so
 * that what a citation shows is what the file was called. It never reaches a pathname - those
 * are derived from the source's id - so a separator or a traversal sequence in one is inert
 * text that has nowhere to escape to.
 */
export function readUploadedPdfDeclaration(submitted: unknown): UploadedPdfDeclarationReading {
  const { filename, sizeInBytes, contentType } = (submitted ?? {}) as UploadedPdfDeclaration

  const title = readTitle(filename, 'source')

  if (!title.accepted) {
    return title
  }

  if (contentType !== UPLOADED_PDF_CONTENT_TYPE) {
    return { accepted: false, message: 'Upload a PDF: no other kind of file can be added.' }
  }

  // A size that is not a whole number of bytes above zero is not a small file: it is a file with
  // nothing in it, or a declaration that never said. Neither is a file being too large, and
  // saying so would tell a reader to shrink something that was never the problem.
  // `typeof` first, though `Number.isInteger` would refuse a non-number on its own: it is what
  // narrows the value to a number for the comparison below, which is the alternative to a cast.
  if (typeof sizeInBytes !== 'number' || !Number.isInteger(sizeInBytes) || sizeInBytes <= 0) {
    return { accepted: false, message: 'This file is empty, or its size could not be read.' }
  }

  if (sizeInBytes > MAXIMUM_UPLOADED_PDF_BYTES) {
    return {
      accepted: false,
      message: `A PDF is at most ${MAXIMUM_UPLOADED_PDF_BYTES / 1024 / 1024} MB.`,
    }
  }

  return { accepted: true, filename: title.title }
}

/**
 * Where a source's uploaded PDF is stored, which is derived from the source's own id and from
 * nothing the user supplied. The id is the row that owns the object, so every stored object has
 * a record behind it and no two sources can ever name the same one.
 */
export function blobPathnameForSource(sourceId: string): string {
  return `sources/${sourceId}.pdf`
}

/**
 * What every PDF opens with, and the only thing about a stored object that can be checked
 * against the bytes themselves rather than against what somebody said about them.
 */
const PDF_MAGIC_NUMBER = '%PDF-'

/** How much of a stored object has to be read to tell whether it is a PDF at all. */
export const PDF_MAGIC_NUMBER_LENGTH = PDF_MAGIC_NUMBER.length

/**
 * Whether what was stored is a PDF, judged on the bytes rather than on the content type the
 * browser declared - which is a claim anybody can make about any file, and the whole reason the
 * bytes are looked at once they have landed.
 */
export function startWithThePdfMagicNumber(leadingBytes: Uint8Array): boolean {
  // Read as latin1 so that every byte decodes to the character it stands for, and asked about
  // the start rather than the whole, so a caller that read a byte more than it had to is not
  // told its PDF is not one.
  return Buffer.from(leadingBytes).toString('latin1').startsWith(PDF_MAGIC_NUMBER)
}
