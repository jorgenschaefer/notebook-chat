import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserIdForRequest } from '@/lib/auth/currentUser'
import { answerQuestionAboutNotebook } from '@/lib/chat/answerQuestionAboutNotebook'
import { MAXIMUM_QUESTION_LENGTH } from '@/lib/chat/askedQuestion'
import { BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS } from '@/app/notebooks/[notebookId]/askQuestionFromBrowser'
import { BEFORE_A_QUESTION_TO_THE_MODEL_IS_GIVEN_UP_ON_MS } from '@/lib/gemini/groundedAnswer'
import { maxDuration, POST } from './route'

vi.mock('@/lib/auth/currentUser', () => ({ getCurrentUserIdForRequest: vi.fn() }))
vi.mock('@/lib/chat/answerQuestionAboutNotebook', () => ({
  answerQuestionAboutNotebook: vi.fn(),
}))

const getCurrentUserIdForRequestStub = vi.mocked(getCurrentUserIdForRequest)
const answerQuestionAboutNotebookStub = vi.mocked(answerQuestionAboutNotebook)

const notebookId = 'the-notebook'

const turns = [
  { id: 'asked', author: 'USER' as const, body: 'Who built them?', citations: [] },
  { id: 'answered', author: 'ASSISTANT' as const, body: 'Roman engineers.', citations: [] },
]

function askRequest(body: unknown): [NextRequest, { params: Promise<{ notebookId: string }> }] {
  return [
    new NextRequest(`https://notebooklm.example/api/notebooks/${notebookId}/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ notebookId }) },
  ]
}

const ask = (body: unknown = { question: 'Who built them?' }) => POST(...askRequest(body))

beforeEach(() => {
  getCurrentUserIdForRequestStub.mockReset()
  getCurrentUserIdForRequestStub.mockResolvedValue('the-signed-in-user')
  answerQuestionAboutNotebookStub.mockReset()
  answerQuestionAboutNotebookStub.mockResolvedValue({ outcome: 'answered', turns })
})

describe('the route that answers a question', () => {
  it('is given the whole minute a buffered answer may take to arrive', () => {
    // The answer is not streamed, so the whole generation has to fit inside one invocation:
    // the function's limit is the answer's limit, and it is a chosen number rather than a
    // default. The composer gives up five seconds earlier, so a slow call is a retryable
    // refusal rather than an answer cut in half.
    expect(maxDuration).toBe(60)
  })

  it('outlasts the deadline the composer gives up on, so a slow answer is never cut in half', () => {
    expect(BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS).toBe(55_000)
    expect(BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS).toBeLessThan(maxDuration * 1000)
  })

  it('outlasts the deadline the model itself is given, which is the innermost of the three', () => {
    // Each deadline sits inside the next, so a generation that runs long is abandoned by the
    // part of the system that can still say something useful about it rather than by the
    // platform: the model call first, then the composer, then the function.
    expect(BEFORE_A_QUESTION_TO_THE_MODEL_IS_GIVEN_UP_ON_MS).toBeLessThan(
      BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS,
    )
  })
})

describe('a question a signed-in reader asks', () => {
  it('is answered for that reader, and about the notebook the path named', async () => {
    await ask({ question: '  Who built them?  ' })

    expect(answerQuestionAboutNotebookStub).toHaveBeenCalledWith(
      'the-signed-in-user',
      notebookId,
      'Who built them?',
    )
  })

  it('comes back as both turns of the exchange, ready to be shown', async () => {
    const response = await ask()

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ turns })
  })
})

describe('a question that could not be read out of the request', () => {
  it('is refused with what is wrong with it, and nothing is asked of the model', async () => {
    const response = await ask({ question: '   ' })

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      message: 'Type a question about the sources in this notebook.',
    })
    expect(answerQuestionAboutNotebookStub).not.toHaveBeenCalled()
  })

  it('is refused when it is longer than a question may be', async () => {
    const response = await ask({ question: 'a'.repeat(MAXIMUM_QUESTION_LENGTH + 1) })

    expect(response.status).toBe(400)
    expect(answerQuestionAboutNotebookStub).not.toHaveBeenCalled()
  })

  it('is refused when the body is not JSON at all', async () => {
    const response = await ask('not json')

    expect(response.status).toBe(400)
    expect(answerQuestionAboutNotebookStub).not.toHaveBeenCalled()
  })
})

describe('a question asked by a visitor who is not signed in', () => {
  it('is refused without a notebook being looked for, and says nothing of one', async () => {
    getCurrentUserIdForRequestStub.mockResolvedValue(null)

    const response = await ask()

    expect(response.status).toBe(401)
    expect(answerQuestionAboutNotebookStub).not.toHaveBeenCalled()
  })
})

describe('a question that was not answered', () => {
  it('is a notebook that is not there when the notebook is not the asker’s', async () => {
    answerQuestionAboutNotebookStub.mockResolvedValue({ outcome: 'noSuchNotebook' })

    const response = await ask()

    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toMatchObject({ message: 'No such notebook.' })
  })

  it('says a source is needed first when nothing in the notebook is ready to answer from', async () => {
    answerQuestionAboutNotebookStub.mockResolvedValue({ outcome: 'noReadySource' })

    const response = await ask()

    // Not a moment to wait for and not a bad request: the notebook needs a source in it, which
    // is something its owner does rather than something that comes right on its own.
    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({
      message: 'Add a source to this notebook before asking a question of it.',
    })
  })

  it('says it can be asked again when the model did not answer', async () => {
    answerQuestionAboutNotebookStub.mockResolvedValue({ outcome: 'couldNotBeAnswered' })

    const response = await ask()

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({
      message: 'The answer did not arrive. Ask again in a moment.',
    })
  })

  it('says when the hour’s allowance comes back when it has been spent', async () => {
    answerQuestionAboutNotebookStub.mockResolvedValue({
      outcome: 'rateLimited',
      resetsAt: new Date('2026-08-21T10:00:00.000Z'),
      retryAfterSeconds: 600,
    })

    const response = await ask()

    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('600')
    await expect(response.json()).resolves.toMatchObject({
      resetsAt: '2026-08-21T10:00:00.000Z',
    })
  })
})
