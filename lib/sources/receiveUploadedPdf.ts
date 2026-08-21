import { deleteStoredPdf, readLeadingBytesOfStoredPdf } from '@/lib/blob/uploadedPdfStore'
import { publishSourceForIngestion } from '@/lib/ingestion/ingestionQueue'
import {
  getSourceAwaitingItsUploadOwnedBy,
  recordSourceIngestionFailed,
  type SourceAwaitingItsUpload,
} from '@/lib/notebooks/notebookStore'
import { PDF_MAGIC_NUMBER_LENGTH, startWithThePdfMagicNumber } from './uploadedPdfSource'

export type UploadedPdfReception =
  | { outcome: 'received' }
  | { outcome: 'refused'; message: string }
  | { outcome: 'noSuchSource' }

/** Why a stored object was thrown away, in words its owner can act on. */
const NOT_A_PDF = 'This file is not a PDF.'
const NEVER_ARRIVED = 'This file did not finish uploading.'

/**
 * Takes delivery of an uploaded PDF: reads what was actually stored, and either hands the source
 * to the queue or throws the file away.
 *
 * This is the only moment the bytes themselves can be judged. Everything before it went on what
 * the browser said the file was, and everything after it happens inside the search index - so a
 * file that is not a PDF is caught here or not at all, and being caught here is what keeps a
 * single byte of it from ever being sent to be indexed.
 *
 * The object is deleted before the source is written off, which is the order every removal in
 * this application takes: a row saying the file is gone while the file is still stored is the
 * one outcome nothing afterwards would notice.
 */
export async function receiveUploadedPdf(
  ownerId: string,
  sourceId: string,
): Promise<UploadedPdfReception> {
  const source = await getSourceAwaitingItsUploadOwnedBy(ownerId, sourceId)

  // Nothing of this owner's is waiting for a file - the id names none of theirs, or the upload it
  // named has already been answered for. Either way there is nothing here to take delivery of.
  if (!source) {
    return { outcome: 'noSuchSource' }
  }

  const leadingBytes = await readLeadingBytesOfStoredPdf(
    source.blobPathname,
    PDF_MAGIC_NUMBER_LENGTH,
  )

  // Nothing stored, or something stored with nothing in it: both are an upload that stopped
  // part way rather than a file that turned out to be the wrong kind, and a reader told the
  // wrong one of those would go looking for a fault in a file that is perfectly good.
  if (!leadingBytes?.length) {
    return refuseTheUpload(ownerId, source, NEVER_ARRIVED)
  }

  if (!startWithThePdfMagicNumber(leadingBytes)) {
    return refuseTheUpload(ownerId, source, NOT_A_PDF)
  }

  await publishSourceForIngestion({ ownerId, sourceId })

  return { outcome: 'received' }
}

async function refuseTheUpload(
  ownerId: string,
  source: SourceAwaitingItsUpload,
  message: string,
): Promise<UploadedPdfReception> {
  await deleteStoredPdf(source.blobPathname)
  await recordSourceIngestionFailed(ownerId, source.id, message)

  return { outcome: 'refused', message }
}
