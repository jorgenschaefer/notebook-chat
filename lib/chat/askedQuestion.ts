import { canBeStored } from '@/lib/text/storableText'

/**
 * Long enough for a question that quotes the passage it is about, and short enough that the
 * question itself is never the reason a conversation stops fitting inside one model call.
 */
export const MAXIMUM_QUESTION_LENGTH = 2_000

/**
 * Why a notebook with nothing indexed in it cannot be asked anything, said once and read in the
 * two places that say it: the caption under the composer that is shut because of it, and the
 * refusal the route answers a question sent to one anyway.
 */
export const A_SOURCE_IS_NEEDED_FIRST =
  'Add a source to this notebook before asking a question of it.'

export type AskedQuestionReading =
  | { accepted: true; question: string }
  | { accepted: false; message: string }

/**
 * The question a request is asking, read out of whatever was submitted.
 *
 * Takes `unknown` because both ends call it: the composer hands it what was typed, and the route
 * hands it a parsed request body, which carries a question only if whoever sent it felt like
 * including one.
 */
export function readAskedQuestion(submitted: unknown): AskedQuestionReading {
  const { question: submittedQuestion } = (submitted ?? {}) as { question?: unknown }

  // Trimmed at both ends and nowhere within: a question typed across several lines keeps them.
  const question = typeof submittedQuestion === 'string' ? submittedQuestion.trim() : ''

  if (!question) {
    return { accepted: false, message: 'Type a question about the sources in this notebook.' }
  }

  // Refused here rather than at the write, which by then is after the model has been paid.
  if (!canBeStored(question)) {
    return {
      accepted: false,
      message: 'Type a question in plain text: this carries a character that cannot be stored.',
    }
  }

  // Characters as a reader counts them, matching the rule pasted text is held to: a question
  // written in an accented or non-Latin script should not be refused early for its encoding.
  if ([...question].length > MAXIMUM_QUESTION_LENGTH) {
    return {
      accepted: false,
      message: `A question is at most ${MAXIMUM_QUESTION_LENGTH.toLocaleString('en-GB')} characters.`,
    }
  }

  return { accepted: true, question }
}
