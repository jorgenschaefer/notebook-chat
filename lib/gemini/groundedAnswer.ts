/**
 * @file The thin edge over Gemini's generation API. It puts one composed question to the model
 * with the file search tool bound to one store, and answers with the text that came back. What
 * to ask, and what the model is told about how to answer it, is composed in front of this file
 * and is tested there; what is here is the shape the SDK wants it in.
 *
 * Google's own client, deliberately, and not the Vercel AI SDK that the rest of a Next.js
 * application would reach for. The AI SDK does reach file search and does honour the store
 * binding, but a retrieved passage arrives from it carrying only a title, its text and the store
 * it came from - the page number is dropped, and the raw response body is not exposed, so it
 * cannot be recovered afterwards either. A page number is most of what a citation on a PDF is
 * worth to a reader, and the identical question against the identical store returns one through
 * this client. The suite would not catch the swap: everything below stubs the response shape it
 * expects, so the stubs would move to the new shape along with the code, and the loss would show
 * up only as citations that no longer say where to look.
 */
import type { MessageAuthor } from '@/lib/notebooks/notebookStore'
import { readAnswerGroundings, type AnswerGrounding } from './answerGroundings'
import { geminiClient } from './geminiClient'

/**
 * How long the model is given before the call is abandoned.
 *
 * Below the deadline the composer gives up on, so a generation that runs long ends here, with
 * nothing written down and a refusal the reader can act on - rather than finishing into a request
 * nobody is waiting on any more and leaving an exchange on the conversation that its owner was
 * told had never arrived.
 */
export const BEFORE_A_QUESTION_TO_THE_MODEL_IS_GIVEN_UP_ON_MS = 50_000

/** One turn of the conversation a question is asked at the end of. */
export interface QuestionTurn {
  author: MessageAuthor
  body: string
}

/**
 * A question as it is put to the model: the store its answer must be retrieved from, what the
 * model is told about answering, and the conversation so far ending in the question itself.
 *
 * The store is one name rather than a list, because a question is asked of one notebook and the
 * notebook's own store is the only index its answer may come from.
 */
export interface GroundedQuestion {
  fileSearchStoreName: string
  systemInstruction: string
  turns: QuestionTurn[]
}

/**
 * What the model wrote, and what it says each stretch of it was grounded in.
 *
 * The two belong together and are never apart: a grounding locates itself by counting bytes into
 * this exact text, so a grounding beside any other answer points at nothing in particular.
 */
export interface GroundedAnswer {
  text: string
  groundings: AnswerGrounding[]
}

/**
 * Puts a question to the model and answers with what it wrote and what it grounded that in.
 *
 * One complete response rather than a stream: the whole answer is in hand before anything is
 * written down, so there is no half-written turn to reconcile if the call fails.
 */
export async function generateGroundedAnswer(question: GroundedQuestion): Promise<GroundedAnswer> {
  const model = process.env.GEMINI_CHAT_MODEL

  // Read here rather than compiled in: a model id goes stale - one that answered yesterday
  // returns 404 for a new project today - and it should be changeable without shipping code.
  if (!model) {
    throw new Error('GEMINI_CHAT_MODEL is not set; the application cannot ask Gemini anything.')
  }

  const answer = await geminiClient().models.generateContent({
    model,
    contents: question.turns.map(({ author, body }) => ({
      role: author === 'USER' ? 'user' : 'model',
      parts: [{ text: body }],
    })),
    config: {
      abortSignal: AbortSignal.timeout(BEFORE_A_QUESTION_TO_THE_MODEL_IS_GIVEN_UP_ON_MS),
      systemInstruction: question.systemInstruction,
      tools: [{ fileSearch: { fileSearchStoreNames: [question.fileSearchStoreName] } }],
    },
  })

  // The accessor concatenates every part that carries text and leaves out the model's own
  // thinking, which is the assembly this needs: a part may carry a thought signature and no text
  // at all. Nothing came back with text in it is a failure rather than an empty turn.
  const text = answer.text ?? ''

  if (!text.trim()) {
    throw new Error('Gemini answered with no text in it')
  }

  return {
    // Tidied at the end only, and never at the front. The groundings locate themselves by
    // counting bytes from the start of this text, so a space taken off the front would move
    // every one of them along with it, while a newline taken off the end moves nothing.
    text: text.trimEnd(),
    groundings: readAnswerGroundings(answer.candidates?.[0]?.groundingMetadata),
  }
}
