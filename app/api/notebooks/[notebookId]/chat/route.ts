import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import {
  answerQuestionAboutNotebook,
  type AnsweredQuestion,
} from '@/lib/chat/answerQuestionAboutNotebook'
import { A_SOURCE_IS_NEEDED_FIRST, readAskedQuestion } from '@/lib/chat/askedQuestion'
import { refuseUntilTheLimitResets } from '@/lib/rateLimit/tooManyRequests'

/**
 * How long this route may take to answer. The answer is not streamed, so the whole retrieval and
 * generation has to finish inside one invocation - which makes the function's limit the answer's
 * limit, and a number worth choosing rather than inheriting. A minute sits inside the ceiling on
 * every plan, and the composer gives up five seconds earlier, so a call that runs long comes
 * back as something the reader can send again rather than as an answer cut off part way.
 */
export const maxDuration = 60

/**
 * Answers one question from the sources of one notebook, and writes the exchange down.
 *
 * One complete response: the reader waits, and what comes back is the pair of turns as they were
 * stored. Nothing is written when nothing was answered, so there is no partial exchange for a
 * reader to be shown or for the next question to carry.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ notebookId: string }> },
): Promise<Response> {
  const ownerId = await getCurrentUserIdForRequest(request)

  if (!ownerId) {
    return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  }

  const submitted: unknown = await request.json().catch(() => null)
  const asked = readAskedQuestion(submitted)

  if (!asked.accepted) {
    return NextResponse.json({ message: asked.message }, { status: 400 })
  }

  const { notebookId } = await params
  const answered = await answerQuestionAboutNotebook(ownerId, notebookId, asked.question)

  if (answered.outcome !== 'answered') {
    return refuseToAnswer(answered)
  }

  return NextResponse.json({ turns: answered.turns })
}

/** A question that was not answered, which is every outcome but the one that answered it. */
type UnansweredQuestion = Exclude<AnsweredQuestion, { outcome: 'answered' }>

function refuseToAnswer(refusal: UnansweredQuestion): NextResponse {
  switch (refusal.outcome) {
    case 'rateLimited':
      return refuseUntilTheLimitResets('You have asked as many questions as an hour allows.', refusal)

    // A notebook that is somebody else's is answered exactly as one nobody has ever created:
    // which of the two it was is the one thing holding the id was meant to find out.
    case 'noSuchNotebook':
      return NextResponse.json({ message: 'No such notebook.' }, { status: 404 })

    // Not a moment to wait for: the notebook needs a source indexed in it, which is its owner's
    // to do rather than something that comes right on its own.
    case 'noReadySource':
      return NextResponse.json({ message: A_SOURCE_IS_NEEDED_FIRST }, { status: 409 })

    // Nothing was written down, so asking the same question again is the whole of the recovery.
    case 'couldNotBeAnswered':
      return NextResponse.json(
        { message: 'The answer did not arrive. Ask again in a moment.' },
        { status: 503 },
      )
  }
}
