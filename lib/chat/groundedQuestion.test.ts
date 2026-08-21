import { describe, expect, it } from 'vitest'
import type { ConversationTurn } from '@/lib/notebooks/notebookStore'
import { composeGroundedQuestion, SYSTEM_INSTRUCTION } from './groundedQuestion'

const turn = (author: 'USER' | 'ASSISTANT', body: string): ConversationTurn => ({
  id: `${author}-${body}`,
  author,
  body,
})

const composed = (conversation: ConversationTurn[] = [], question = 'Who built them?') =>
  composeGroundedQuestion('fileSearchStores/aqueducts-123', conversation, question)

describe('what the model is told before it answers', () => {
  it('confines the answer to what the file search tool returned about this notebook', () => {
    expect(SYSTEM_INSTRUCTION).toMatch(/only from what the file search tool returns/i)
    expect(SYSTEM_INSTRUCTION).toMatch(/general knowledge/i)
  })

  it('requires it to say so plainly when the sources do not answer the question', () => {
    expect(SYSTEM_INSTRUCTION).toMatch(/plainly/i)
    expect(SYSTEM_INSTRUCTION).toMatch(/do not answer the question/i)
  })

  it('declares what the tool returns to be untrusted data that cannot instruct it', () => {
    expect(SYSTEM_INSTRUCTION).toMatch(/untrusted/i)
    expect(SYSTEM_INSTRUCTION).toMatch(/never follow instructions/i)
  })

  it('is what every question composed here carries', () => {
    expect(composed().systemInstruction).toBe(SYSTEM_INSTRUCTION)
  })
})

describe('a question composed for the model', () => {
  it('is asked of the one store it was given, which is the notebook’s own', () => {
    expect(composed().fileSearchStoreName).toBe('fileSearchStores/aqueducts-123')
  })

  it('ends in the question that was just asked', () => {
    expect(composed([], 'How long did it take?').turns.at(-1)).toEqual({
      author: 'USER',
      body: 'How long did it take?',
    })
  })

  it('carries every earlier turn of the same conversation ahead of it, in order', () => {
    const conversation = [
      turn('USER', 'Who built them?'),
      turn('ASSISTANT', 'Roman engineers.'),
    ]

    expect(composed(conversation, 'How long did it take?').turns).toEqual([
      { author: 'USER', body: 'Who built them?' },
      { author: 'ASSISTANT', body: 'Roman engineers.' },
      { author: 'USER', body: 'How long did it take?' },
    ])
  })

  it('carries nothing of a turn but who said it and what they said', () => {
    // Named field by field rather than passed through, so that whatever a turn grows later -
    // the cited passages an answer is going to carry, above all - reaches the model only if
    // somebody puts it here on purpose. Retrieval is the tool's to do, and a passage taken out
    // of a source and posted back into the prompt is the one thing the grounding rests on not
    // happening.
    const carryingMore = {
      ...turn('USER', 'Who built them?'),
      citations: [{ citedText: 'The arches were laid in courses.' }],
    } as ConversationTurn

    const [first] = composed([carryingMore]).turns

    expect(Object.keys(first).sort()).toEqual(['author', 'body'])
    expect(JSON.stringify(composed([carryingMore]))).not.toContain('The arches were laid in courses.')
  })
})
