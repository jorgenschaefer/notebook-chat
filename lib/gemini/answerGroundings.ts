import type { GroundingChunk, GroundingMetadata, GroundingSupport } from '@google/genai'

/**
 * One passage of one document the model was shown, together with the stretch of its answer that
 * passage was attributed to.
 *
 * The document is named by its display name and by nothing else, because that is the only thing
 * a grounding carries about it: no resource name, no id, nothing else to look it up by. The
 * passage is copied out here because the search index will not read a document back, so this is
 * the only moment the retrieved text can be kept at all.
 *
 * The offsets are counted in the bytes of the answer's UTF-8 encoding rather than in its
 * characters, which is how they arrived and how they must be used.
 */
export interface AnswerGrounding {
  documentDisplayName: string
  citedText: string
  pageNumber: number | null
  startIndex: number
  endIndex: number
}

/**
 * What the model said its answer was grounded in, read out of the metadata it came back with.
 *
 * One grounding per passage per stretch: a single sentence is often attributed to several
 * passages at once, and each of those is its own thing for a reader to check. Anything there is
 * nothing to show for is dropped rather than carried along half-formed - a passage naming no
 * document cannot be resolved to a source, and a stretch with no end has nowhere to put a marker.
 */
export function readAnswerGroundings(metadata: GroundingMetadata | undefined): AnswerGrounding[] {
  const chunks = metadata?.groundingChunks ?? []

  return (metadata?.groundingSupports ?? []).flatMap((support) =>
    (support.groundingChunkIndices ?? []).flatMap((chunkIndex) =>
      groundingIn(support, chunks[chunkIndex]),
    ),
  )
}

/** The one grounding a stretch and a passage make between them, or nothing when they make none. */
function groundingIn(
  support: GroundingSupport,
  chunk: GroundingChunk | undefined,
): AnswerGrounding[] {
  const passage = chunk?.retrievedContext
  const { startIndex, endIndex } = support.segment ?? {}

  // A stretch of the answer is delimited by where it ends: an absent start is the beginning of
  // the answer, which is how a zero arrives, but an absent end names no stretch at all.
  if (!passage?.title || !passage.text || endIndex === undefined) {
    return []
  }

  return [
    {
      documentDisplayName: passage.title,
      citedText: passage.text,
      // Kept as it came back. It is where the retrieved passage begins rather than where the
      // sentence it supports sits, so a page adjusted to look right on an interior page would be
      // wrong on the first and last, which are the ones it is already exact on.
      pageNumber: passage.pageNumber ?? null,
      startIndex: startIndex ?? 0,
      endIndex,
    },
  ]
}
