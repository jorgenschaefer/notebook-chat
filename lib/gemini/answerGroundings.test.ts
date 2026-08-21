import type { GroundingMetadata } from '@google/genai'
import { describe, expect, it } from 'vitest'
import { readAnswerGroundings } from './answerGroundings'

const aChunk = (displayName: string, text: string, pageNumber?: number) => ({
  retrievedContext: { title: displayName, text, pageNumber, fileSearchStore: 'fileSearchStores/x' },
})

const aSupport = (chunkIndices: number[], startIndex: number | undefined, endIndex: number) => ({
  groundingChunkIndices: chunkIndices,
  segment: { startIndex, endIndex },
})

const metadata = (overrides: GroundingMetadata = {}): GroundingMetadata => ({
  groundingChunks: [aChunk('src-aqueducts', 'Laid in courses of tufa.', 16)],
  groundingSupports: [aSupport([0], 12, 48)],
  ...overrides,
})

describe('what the model says its answer was grounded in', () => {
  it('is one grounding per passage a stretch of the answer was attributed to', () => {
    expect(readAnswerGroundings(metadata())).toEqual([
      {
        documentDisplayName: 'src-aqueducts',
        citedText: 'Laid in courses of tufa.',
        pageNumber: 16,
        startIndex: 12,
        endIndex: 48,
      },
    ])
  })

  it('names the document only by the display name it was uploaded under', () => {
    const [grounding] = readAnswerGroundings(metadata())

    expect(grounding.documentDisplayName).toBe('src-aqueducts')
  })

  it('carries no page for a passage that came back without one, as pasted text does', () => {
    const [grounding] = readAnswerGroundings(
      metadata({ groundingChunks: [aChunk('src-notes', 'Pasted in by hand.')] }),
    )

    expect(grounding.pageNumber).toBeNull()
  })

  it('carries the page exactly as it came back, which is where the passage begins', () => {
    const [grounding] = readAnswerGroundings(
      metadata({ groundingChunks: [aChunk('src-book', 'On an interior page.', 15)] }),
    )

    expect(grounding.pageNumber).toBe(15)
  })

  it('starts at the beginning of the answer when no start was given, which is how zero arrives', () => {
    const [grounding] = readAnswerGroundings(
      metadata({ groundingSupports: [aSupport([0], undefined, 40)] }),
    )

    expect(grounding.startIndex).toBe(0)
  })

  it('is one grounding for each passage a single stretch was attributed to', () => {
    expect(
      readAnswerGroundings(
        metadata({
          groundingChunks: [aChunk('src-one', 'The first passage.'), aChunk('src-two', 'The second.')],
          groundingSupports: [aSupport([0, 1], 0, 30)],
        }),
      ).map(({ documentDisplayName, citedText }) => [documentDisplayName, citedText]),
    ).toEqual([
      ['src-one', 'The first passage.'],
      ['src-two', 'The second.'],
    ])
  })

  it('is nothing at all when the model grounded its answer in nothing', () => {
    expect(readAnswerGroundings(undefined)).toEqual([])
    expect(readAnswerGroundings({})).toEqual([])
  })
})

describe('a grounding there is nothing to be made of', () => {
  it('is left out when the chunk it points at is not there', () => {
    expect(readAnswerGroundings(metadata({ groundingSupports: [aSupport([7], 0, 40)] }))).toEqual([])
  })

  it('is left out when the chunk came from somewhere other than a retrieved document', () => {
    expect(
      readAnswerGroundings(metadata({ groundingChunks: [{ web: { uri: 'https://example.invalid' } }] })),
    ).toEqual([])
  })

  it('is left out when the chunk names no document, which is the only thing that resolves it', () => {
    expect(
      readAnswerGroundings(metadata({ groundingChunks: [{ retrievedContext: { text: 'Nameless.' } }] })),
    ).toEqual([])
  })

  it('is left out when the passage itself came back empty, leaving nothing to show a reader', () => {
    expect(
      readAnswerGroundings(metadata({ groundingChunks: [aChunk('src-aqueducts', '')] })),
    ).toEqual([])
  })

  it('is left out when the stretch it grounds has no end, which is where its marker would go', () => {
    expect(
      readAnswerGroundings(metadata({ groundingSupports: [{ groundingChunkIndices: [0], segment: {} }] })),
    ).toEqual([])
    expect(
      readAnswerGroundings(metadata({ groundingSupports: [{ groundingChunkIndices: [0] }] })),
    ).toEqual([])
  })
})
