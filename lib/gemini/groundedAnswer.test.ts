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
  it('is answered with what came back', async () => {
    await expect(generateGroundedAnswer(question())).resolves.toBe('Roman engineers built them.')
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

describe('an answer that came back with nothing in it', () => {
  it('is a failure rather than an empty turn written into the conversation', async () => {
    for (const nothing of [{}, { text: '' }, { text: '   ' }]) {
      generateContent.mockResolvedValue(nothing)

      await expect(generateGroundedAnswer(question())).rejects.toThrow(/answered with no text/i)
    }
  })
})
