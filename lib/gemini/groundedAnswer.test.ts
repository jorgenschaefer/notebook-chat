import { GenerateContentResponse } from '@google/genai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { geminiClient } from './geminiClient'
import {
  BEFORE_A_QUESTION_TO_THE_MODEL_IS_GIVEN_UP_ON_MS,
  generateGroundedAnswer,
  type GroundedQuestion,
} from './groundedAnswer'

vi.mock('./geminiClient', () => ({ geminiClient: vi.fn() }))

const generateContent = vi.fn()

const chatModelBefore = process.env.GEMINI_CHAT_MODEL

const question = (overrides: Partial<GroundedQuestion> = {}): GroundedQuestion => ({
  fileSearchStoreName: 'fileSearchStores/aqueducts-123',
  systemInstruction: 'Answer from the sources.',
  turns: [{ author: 'USER', body: 'Who built them?' }],
  ...overrides,
})

/** What the model was asked, as the SDK received it. */
const asAsked = () => generateContent.mock.calls[0][0]

beforeEach(() => {
  process.env.GEMINI_CHAT_MODEL = 'gemini-test-flash'
  generateContent.mockReset()
  generateContent.mockResolvedValue({ text: 'Roman engineers built them.' })
  vi.mocked(geminiClient).mockReset()
  vi.mocked(geminiClient).mockReturnValue({
    models: { generateContent },
  } as unknown as ReturnType<typeof geminiClient>)
})

afterEach(() => {
  process.env.GEMINI_CHAT_MODEL = chatModelBefore
  // Put back rather than left: the deadline test spies on a global, and every test after it
  // would otherwise be handed a signal that has already been spent.
  vi.restoreAllMocks()
})

describe('a question put to the model', () => {
  it('is answered with the text that came back', async () => {
    await expect(generateGroundedAnswer(question())).resolves.toMatchObject({
      text: 'Roman engineers built them.',
    })
  })

  it('is answered with every part that carries text, and with no part that carries none', async () => {
    // The model's own thinking comes back as a part with a signature on it and no text in it.
    // Counted into the answer it would move every byte after it, and every marker that indexes
    // into the answer by one of those bytes with it.
    generateContent.mockResolvedValue(
      Object.assign(new GenerateContentResponse(), {
        candidates: [
          {
            content: {
              parts: [
                { thoughtSignature: 'what the model thought first' },
                { text: 'Die Bögen ' },
                { text: 'wurden gelegt.' },
              ],
            },
          },
        ],
      }),
    )

    await expect(generateGroundedAnswer(question())).resolves.toMatchObject({
      text: 'Die Bögen wurden gelegt.',
    })
  })

  it('is bound to the one store it named, and to no other', async () => {
    await generateGroundedAnswer(question({ fileSearchStoreName: 'fileSearchStores/theirs-9' }))

    expect(asAsked().config.tools).toEqual([
      { fileSearch: { fileSearchStoreNames: ['fileSearchStores/theirs-9'] } },
    ])
  })

  it('carries the instruction it was composed with', async () => {
    await generateGroundedAnswer(question({ systemInstruction: 'Say only what the sources say.' }))

    expect(asAsked().config.systemInstruction).toBe('Say only what the sources say.')
  })

  it('is put to the model the deployment names, which goes stale and is not compiled in', async () => {
    process.env.GEMINI_CHAT_MODEL = 'gemini-9.9-flash'

    await generateGroundedAnswer(question())

    expect(asAsked().model).toBe('gemini-9.9-flash')
  })

  it('is refused outright when no model is named, rather than guessed at', async () => {
    delete process.env.GEMINI_CHAT_MODEL

    await expect(generateGroundedAnswer(question())).rejects.toThrow(/GEMINI_CHAT_MODEL/)
    expect(generateContent).not.toHaveBeenCalled()
  })
})

describe('a model that takes longer than a question is waited for', () => {
  it('is given the fifty seconds the deadline is written down as', () => {
    expect(BEFORE_A_QUESTION_TO_THE_MODEL_IS_GIVEN_UP_ON_MS).toBe(50_000)
  })

  it('is abandoned on that deadline, rather than answering into a request nobody is waiting on', async () => {
    // The deadline as it would be reached: the signal is already spent, and the call ends on it
    // rather than on anything the model went on to say.
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(
      AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError')),
    )
    generateContent.mockImplementation(({ config }: { config: { abortSignal?: AbortSignal } }) =>
      Promise.reject(config.abortSignal?.reason ?? new Error('the call was not given a deadline')),
    )

    await expect(generateGroundedAnswer(question())).rejects.toThrow(/timed out/i)
    expect(AbortSignal.timeout).toHaveBeenCalledWith(BEFORE_A_QUESTION_TO_THE_MODEL_IS_GIVEN_UP_ON_MS)
  })
})

describe('the turns a question carries', () => {
  it('are the conversation in order, each spoken by the side that wrote it', async () => {
    await generateGroundedAnswer(
      question({
        turns: [
          { author: 'USER', body: 'Who built them?' },
          { author: 'ASSISTANT', body: 'Roman engineers.' },
          { author: 'USER', body: 'How long did it take?' },
        ],
      }),
    )

    expect(asAsked().contents).toEqual([
      { role: 'user', parts: [{ text: 'Who built them?' }] },
      { role: 'model', parts: [{ text: 'Roman engineers.' }] },
      { role: 'user', parts: [{ text: 'How long did it take?' }] },
    ])
  })
})

describe('what an answer says it was grounded in', () => {
  const groundedIn = (metadata: unknown) => {
    generateContent.mockResolvedValue({
      text: 'Roman engineers built them.',
      candidates: [{ groundingMetadata: metadata }],
    })

    return generateGroundedAnswer(question())
  }

  it('is read out of the metadata the model returned, and out of nothing else', async () => {
    await expect(
      groundedIn({
        groundingChunks: [
          {
            retrievedContext: {
              title: 'src-aqueducts',
              text: 'Laid in courses of tufa.',
              pageNumber: 16,
            },
          },
        ],
        groundingSupports: [{ groundingChunkIndices: [0], segment: { startIndex: 4, endIndex: 27 } }],
      }),
    ).resolves.toMatchObject({
      groundings: [
        {
          documentDisplayName: 'src-aqueducts',
          citedText: 'Laid in courses of tufa.',
          pageNumber: 16,
          startIndex: 4,
          endIndex: 27,
        },
      ],
    })
  })

  it('is nothing at all when the answer came back grounded in nothing', async () => {
    await expect(groundedIn(undefined)).resolves.toMatchObject({ groundings: [] })
    await expect(generateGroundedAnswer(question())).resolves.toMatchObject({ groundings: [] })
  })
})

describe('an answer that came back padded with whitespace', () => {
  it('keeps every byte in front of it, which is what its groundings are counted from', async () => {
    generateContent.mockResolvedValue({ text: '\n  Roman engineers built them.' })

    await expect(generateGroundedAnswer(question())).resolves.toMatchObject({
      text: '\n  Roman engineers built them.',
    })
  })

  it('is tidied at the end, where taking a byte off moves nothing that comes before it', async () => {
    generateContent.mockResolvedValue({ text: 'Roman engineers built them.\n\n' })

    await expect(generateGroundedAnswer(question())).resolves.toMatchObject({
      text: 'Roman engineers built them.',
    })
  })
})

describe('an answer that came back with nothing in it', () => {
  it('is a failure rather than an empty turn written into the conversation', async () => {
    for (const nothing of [{}, { text: '' }, { text: '   ' }]) {
      generateContent.mockResolvedValue(nothing)

      await expect(generateGroundedAnswer(question())).rejects.toThrow(/answered with no text/i)
    }
  })
})
