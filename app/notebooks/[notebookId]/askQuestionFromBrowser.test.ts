import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  askQuestionFromBrowser,
  BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS,
} from './askQuestionFromBrowser'

const turns = [
  { id: 'asked', author: 'USER' as const, body: 'Who built them?' },
  { id: 'answered', author: 'ASSISTANT' as const, body: 'Roman engineers.' },
]

const fetchStub = vi.fn()

beforeEach(() => {
  fetchStub.mockReset()
  vi.stubGlobal('fetch', fetchStub)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const answering = (status: number, body: unknown) =>
  fetchStub.mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  )

const ask = (question = 'Who built them?', notebookId = 'aqueducts') =>
  askQuestionFromBrowser(notebookId, question)

describe('a question sent from the composer', () => {
  it('goes to the notebook it is about, as the question that was typed', async () => {
    answering(200, { turns })

    await ask('Who built them?')

    expect(fetchStub).toHaveBeenCalledWith('/api/notebooks/aqueducts/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'Who built them?' }),
      signal: expect.any(AbortSignal),
    })
  })

  it('escapes the notebook id, which arrives from a route segment rather than from us', async () => {
    answering(200, { turns })

    await ask('Who built them?', 'a notebook/../elsewhere')

    expect(fetchStub.mock.calls[0][0]).toBe('/api/notebooks/a%20notebook%2F..%2Felsewhere/chat')
  })

  it('comes back as both turns of the exchange, ready to be shown', async () => {
    answering(200, { turns })

    await expect(ask()).resolves.toEqual({ answered: true, turns })
  })
})

describe('a question that was refused', () => {
  it('is reported in the words the refusal came with, which a reader can act on', async () => {
    answering(409, { message: 'Add a source to this notebook before asking a question of it.' })

    await expect(ask()).resolves.toEqual({
      answered: false,
      message: 'Add a source to this notebook before asking a question of it.',
    })
  })

  it.each([
    ['the request never arrived', () => fetchStub.mockRejectedValue(new Error('offline'))],
    ['something answered that was not this application', () => fetchStub.mockResolvedValue(new Response('<html>'))],
    ['the answer carried no turns at all', () => answering(200, { turns: 'both of them' })],
    ['the refusal carried no words of its own', () => answering(500, {})],
    ['the refusal carried turns anyway', () => answering(500, { turns: [] })],
  ])('is reported as something to try again when it carried nothing to show: %s', async (
    _case,
    happening,
  ) => {
    happening()

    await expect(ask()).resolves.toEqual({
      answered: false,
      message: 'The question could not be answered. Ask again in a moment.',
    })
  })
})

describe('a question the server took too long over', () => {
  it('is waited on for the fifty-five seconds the deadline is written down as', () => {
    expect(BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS).toBe(55_000)
  })

  it('is given up on, and reported as something the reader can ask again', async () => {
    // The deadline as the browser would fire it: the signal is already spent, and the request
    // ends on it rather than on anything the server said.
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(
      AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError')),
    )
    fetchStub.mockImplementation((_url: string, sent: { signal: AbortSignal }) =>
      Promise.reject(sent.signal.reason),
    )

    await expect(ask()).resolves.toEqual({
      answered: false,
      message: 'The question could not be answered. Ask again in a moment.',
    })
    expect(AbortSignal.timeout).toHaveBeenCalledWith(BEFORE_AN_ANSWER_IS_GIVEN_UP_ON_MS)
  })
})
