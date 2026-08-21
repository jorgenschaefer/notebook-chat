import { describe, expect, it } from 'vitest'
import { readAnswerBody, refusalMessage } from '@/lib/http/answerBody'

describe('the message a refusal carries', () => {
  it('is what the application composed for the reader', () => {
    expect(refusalMessage({ message: 'No such notebook.' }, 'It could not be done.')).toBe(
      'No such notebook.',
    )
  })

  it("is the caller's own wording when the answer carried none", () => {
    expect(refusalMessage({}, 'It could not be done.')).toBe('It could not be done.')
  })

  it("is the caller's own wording when what came back was not a message at all", () => {
    expect(
      refusalMessage({ message: { reason: 'a body that is not ours' } }, 'It could not be done.'),
    ).toBe('It could not be done.')
  })
})

describe('what came back in an answer', () => {
  it('is the body the application composed, to read fields out of', async () => {
    await expect(readAnswerBody(Response.json({ notebookId: 'a-notebook' }))).resolves.toEqual({
      notebookId: 'a-notebook',
    })
  })

  it('is empty when what came back was not JSON at all', async () => {
    await expect(
      readAnswerBody(new Response('<html>a gateway error</html>', { status: 502 })),
    ).resolves.toEqual({})
  })

  it('is empty when the answer carried no body to read', async () => {
    await expect(readAnswerBody(Response.json(null))).resolves.toEqual({})
  })

  it('is empty when what came back was JSON but nothing with fields in it', async () => {
    await expect(readAnswerBody(Response.json('a body that is not ours'))).resolves.toEqual({})
    await expect(readAnswerBody(Response.json(['a body that is not ours']))).resolves.toEqual({})
    await expect(readAnswerBody(Response.json(7))).resolves.toEqual({})
  })
})
