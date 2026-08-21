import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerQuestionAboutNotebook, MESSAGES_PER_HOUR } from '@/lib/chat/answerQuestionAboutNotebook'
import { SYSTEM_INSTRUCTION } from '@/lib/chat/groundedQuestion'
import { prisma } from '@/lib/db/prismaClient'
import { generateGroundedAnswer } from '@/lib/gemini/groundedAnswer'
import {
  claimFileSearchStoreForNotebook,
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  getConversationInNotebookOwnedBy,
  recordSourceIndexed,
  recordSourceIngestionFailed,
} from '@/lib/notebooks/notebookStore'
import type { AnswerGrounding } from '@/lib/gemini/answerGroundings'
import { createTestAccount, removeTestAccounts } from './testAccounts'

// The model is the one thing here with no local half: what is asserted is what it was asked,
// and what became of the conversation when it answered or failed to.
vi.mock('@/lib/gemini/groundedAnswer', () => ({ generateGroundedAnswer: vi.fn() }))

const generateGroundedAnswerStub = vi.mocked(generateGroundedAnswer)

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@chat-test.invalid'

const THE_PASTED_BODY = 'The arches of the Aqua Claudia were laid in courses of tufa.'

let owner = ''
let notebookId = ''

/** An answer as the model returns one: what it wrote, and what it says grounded that. */
const anAnswer = (text: string, groundings: AnswerGrounding[] = []) => ({ text, groundings })

/** One passage of one document, as the model reports having been shown it. */
const aGroundingIn = (
  documentDisplayName: string,
  overrides: Partial<AnswerGrounding> = {},
): AnswerGrounding => ({
  documentDisplayName,
  citedText: 'Laid in courses of tufa.',
  pageNumber: null,
  startIndex: 0,
  endIndex: 26,
  ...overrides,
})

/** What the model was asked, which is the whole of what left this application. */
const asAsked = () => generateGroundedAnswerStub.mock.calls[0][0]

const saidBy = (turns: { author: string; body: string }[] | null) =>
  turns?.map(({ author, body }) => [author, body])

/** A notebook of this owner's with a store and one indexed source, ready to be questioned. */
async function notebookReadyToAnswer(ownerId: string, title: string): Promise<string> {
  const notebook = await createNotebookOwnedBy(ownerId, title)
  const source = await createSourceInNotebookOwnedBy(ownerId, notebook.id, {
    title: 'Aqueduct maintenance',
    kind: 'TEXT',
    textBody: THE_PASTED_BODY,
  })

  if (!source.created) throw new Error('the owner could not be given a source')

  await recordSourceIndexed(ownerId, source.source.id, 'documents/aqueducts-1')
  await claimFileSearchStoreForNotebook(
    ownerId,
    notebook.id,
    `fileSearchStores/${title.toLowerCase().replaceAll(' ', '-')}`,
  )

  return notebook.id
}

const ask = (question: string, inNotebook = notebookId, asUser = owner) =>
  answerQuestionAboutNotebook(asUser, inNotebook, question)

async function forgetEveryCountedQuestion(): Promise<void> {
  await prisma.rateLimitCounter.deleteMany({ where: { scope: MESSAGES_PER_HOUR.scope } })
}

beforeEach(async () => {
  generateGroundedAnswerStub.mockReset()
  generateGroundedAnswerStub.mockResolvedValue(anAnswer('Roman engineers built them.'))
  await removeTestAccounts(testDomain)
  await forgetEveryCountedQuestion()
  owner = await createTestAccount('owner', testDomain)
  notebookId = await notebookReadyToAnswer(owner, 'Roman aqueducts')
})

afterEach(async () => {
  await removeTestAccounts(testDomain)
  await forgetEveryCountedQuestion()
})

describe('a question asked of a notebook with something to answer from', () => {
  it('is answered, and both turns are written down together', async () => {
    const answered = await ask('Who built them?')

    expect(answered.outcome).toBe('answered')
    expect(saidBy(await getConversationInNotebookOwnedBy(owner, notebookId))).toEqual([
      ['USER', 'Who built them?'],
      ['ASSISTANT', 'Roman engineers built them.'],
    ])
  })

  it('is answered with the two turns themselves, so the asker need not read them back', async () => {
    const answered = await ask('Who built them?')

    expect(answered.outcome === 'answered' && saidBy(answered.turns)).toEqual([
      ['USER', 'Who built them?'],
      ['ASSISTANT', 'Roman engineers built them.'],
    ])
  })

  it('is put to the model with the store belonging to the notebook it was asked of', async () => {
    const anotherNotebook = await notebookReadyToAnswer(owner, 'Their other notebook')

    await ask('Who built them?', anotherNotebook)

    expect(asAsked().fileSearchStoreName).toBe('fileSearchStores/their-other-notebook')
  })

  it('is put to the model with every earlier turn of that same conversation', async () => {
    await ask('Who built them?')
    generateGroundedAnswerStub.mockResolvedValue(anAnswer('A little over a decade.'))

    await ask('How long did it take?')

    expect(generateGroundedAnswerStub.mock.calls[1][0].turns).toEqual([
      { author: 'USER', body: 'Who built them?' },
      { author: 'ASSISTANT', body: 'Roman engineers built them.' },
      { author: 'USER', body: 'How long did it take?' },
    ])
  })

  it('is put to the model with the whole conversation, however long it has grown', async () => {
    // No window, no summary, no budget: a long conversation getting slower and dearer is the
    // price of a follow-up meaning what its reader meant by it, and clearing it is the way out.
    // Anything that quietly starts dropping the oldest turns would pass every test above, none
    // of which builds a conversation longer than a couple of exchanges.
    const exchanges = 40
    await prisma.message.createMany({
      data: Array.from({ length: exchanges }, (_unused, exchange) => exchange).flatMap(
        (exchange) => {
          const writtenAt = new Date(Date.UTC(2026, 7, 21, 9, 0, exchange))

          return [
            { notebookId, author: 'USER' as const, body: `Question ${exchange}`, createdAt: writtenAt },
            { notebookId, author: 'ASSISTANT' as const, body: `Answer ${exchange}`, createdAt: writtenAt },
          ]
        },
      ),
    })

    await ask('One more question')

    expect(asAsked().turns).toHaveLength(exchanges * 2 + 1)
    expect(asAsked().turns[0]).toEqual({ author: 'USER', body: 'Question 0' })
  })

  it('is put to the model with no turn belonging to another notebook of the same owner', async () => {
    await ask('Who built them?')
    const anotherNotebook = await notebookReadyToAnswer(owner, 'Another notebook')

    await ask('What about here?', anotherNotebook)

    expect(generateGroundedAnswerStub.mock.calls[1][0].turns).toEqual([
      { author: 'USER', body: 'What about here?' },
    ])
  })

  it('is put to the model under the instruction that grounds it and distrusts what it retrieves', async () => {
    await ask('Who built them?')

    expect(asAsked().systemInstruction).toBe(SYSTEM_INSTRUCTION)
  })

  it('carries no source content out of this application at all', async () => {
    await ask('Who built them?')

    // The pasted body sits on the source row within easy reach of a change that means well:
    // putting the passage in the prompt would look like helping and would undo the one thing
    // that keeps a stored document from instructing the model. Retrieval is the tool's to do.
    expect(JSON.stringify(asAsked())).not.toContain(THE_PASTED_BODY)
  })

  it('carries an earlier answer back as the model’s own words, the one way retrieved text returns', async () => {
    generateGroundedAnswerStub.mockResolvedValue(anAnswer(`The sources say: ${THE_PASTED_BODY}`))
    await ask('Who built them?')
    generateGroundedAnswerStub.mockResolvedValue(anAnswer('A little over a decade.'))

    await ask('How long did it take?')

    // An answer is a turn of the conversation and goes back with the next question, which is
    // the one path by which retrieved words can return - and it is the model's own writing
    // rather than anything this application read out of a source row.
    const [, followUp] = generateGroundedAnswerStub.mock.calls

    expect(followUp[0].turns).toContainEqual({
      author: 'ASSISTANT',
      body: `The sources say: ${THE_PASTED_BODY}`,
    })
  })
})

describe('a question the model never answered', () => {
  beforeEach(() => {
    generateGroundedAnswerStub.mockRejectedValue(new Error('the model was unreachable'))
  })

  it('leaves neither turn behind when it was the deadline that ended the call, either', async () => {
    // The deadline as the adapter would raise it. A call abandoned part way is the case the
    // buffering is for: there is no half-written exchange to reconcile, because there is no
    // exchange at all until the whole answer is in hand.
    generateGroundedAnswerStub.mockRejectedValue(
      new DOMException('The operation was aborted.', 'TimeoutError'),
    )

    expect(await ask('Who built them?')).toEqual({ outcome: 'couldNotBeAnswered' })
    expect(await getConversationInNotebookOwnedBy(owner, notebookId)).toEqual([])
  })

  it('leaves neither turn behind, so there is no half-written exchange to read', async () => {
    await ask('Who built them?')

    expect(await getConversationInNotebookOwnedBy(owner, notebookId)).toEqual([])
  })

  it('says it could not be answered, which is something the asker may try again', async () => {
    expect(await ask('Who built them?')).toEqual({ outcome: 'couldNotBeAnswered' })
  })

  it('leaves an earlier exchange exactly as it was', async () => {
    generateGroundedAnswerStub.mockResolvedValueOnce(anAnswer('Roman engineers built them.'))
    await ask('Who built them?')

    await ask('How long did it take?')

    expect(saidBy(await getConversationInNotebookOwnedBy(owner, notebookId))).toEqual([
      ['USER', 'Who built them?'],
      ['ASSISTANT', 'Roman engineers built them.'],
    ])
  })
})

describe('a question answered about a notebook that went while it was being answered', () => {
  it('is a notebook that is not there, and neither turn is written against it', async () => {
    // The notebook is deleted while the model is working, which is the one window in which the
    // read that found it and the write that records the exchange can disagree.
    generateGroundedAnswerStub.mockImplementation(async () => {
      await prisma.notebook.delete({ where: { id: notebookId } })

      return anAnswer('Roman engineers built them.')
    })

    expect(await ask('Who built them?')).toEqual({ outcome: 'noSuchNotebook' })
    expect(await prisma.message.count({ where: { notebook: { ownerId: owner } } })).toBe(0)
  })
})

describe('a question asked of a notebook with nothing ready to answer from', () => {
  it('is refused without the model being asked, when no source has been indexed yet', async () => {
    const empty = await createNotebookOwnedBy(owner, 'An empty notebook')

    expect(await ask('Who built them?', empty.id)).toEqual({ outcome: 'noReadySource' })
    expect(generateGroundedAnswerStub).not.toHaveBeenCalled()
  })

  it('is refused when a store was made for it but nothing in it ever finished indexing', async () => {
    // Reachable rather than hypothetical: the store is claimed before the upload, so ingestion
    // that fails after that leaves a notebook with a store and an index holding nothing. A
    // question put to it would spend a paid call and an hour's allowance on an empty index.
    const notebook = await createNotebookOwnedBy(owner, 'A notebook whose source failed')
    const source = await createSourceInNotebookOwnedBy(owner, notebook.id, {
      title: 'Aqueduct maintenance',
      kind: 'TEXT',
      textBody: THE_PASTED_BODY,
    })

    if (!source.created) throw new Error('the owner could not be given a source')

    await recordSourceIngestionFailed(owner, source.source.id, 'the index would not take it')
    await claimFileSearchStoreForNotebook(owner, notebook.id, 'fileSearchStores/empty-index')

    expect(await ask('Who built them?', notebook.id)).toEqual({ outcome: 'noReadySource' })
    expect(generateGroundedAnswerStub).not.toHaveBeenCalled()
  })

  it('is refused when a source is ready but no store was ever claimed to answer out of', async () => {
    const notebook = await createNotebookOwnedBy(owner, 'A notebook with no store')
    const source = await createSourceInNotebookOwnedBy(owner, notebook.id, {
      title: 'Aqueduct maintenance',
      kind: 'TEXT',
      textBody: THE_PASTED_BODY,
    })

    if (!source.created) throw new Error('the owner could not be given a source')

    await recordSourceIndexed(owner, source.source.id, 'documents/aqueducts-1')

    expect(await ask('Who built them?', notebook.id)).toEqual({ outcome: 'noReadySource' })
    expect(generateGroundedAnswerStub).not.toHaveBeenCalled()
  })

  it('is refused while its only source is still on its way in', async () => {
    const notebook = await createNotebookOwnedBy(owner, 'A notebook still indexing')
    await createSourceInNotebookOwnedBy(owner, notebook.id, {
      title: 'Aqueduct maintenance',
      kind: 'TEXT',
      textBody: THE_PASTED_BODY,
    })

    expect(await ask('Who built them?', notebook.id)).toEqual({ outcome: 'noReadySource' })
    expect(generateGroundedAnswerStub).not.toHaveBeenCalled()
  })
})

describe('a question asked of a notebook that is not the asker’s', () => {
  it('is refused as a notebook that is not there, and nothing is asked or written', async () => {
    const anotherUser = await createTestAccount('another-user', testDomain)
    const theirs = await notebookReadyToAnswer(anotherUser, 'Their notebook')

    expect(await ask('Who built them?', theirs)).toEqual({ outcome: 'noSuchNotebook' })
    expect(generateGroundedAnswerStub).not.toHaveBeenCalled()
    expect(await getConversationInNotebookOwnedBy(anotherUser, theirs)).toEqual([])
  })
})

describe('the hour’s allowance of questions', () => {
  it('is sixty, which is what the limit is written down as being', () => {
    expect(MESSAGES_PER_HOUR).toMatchObject({ attempts: 60, windowMs: 60 * 60 * 1000 })
  })

  it('refuses the question after the last one, with the moment it comes back', async () => {
    await countQuestionsAgainst(owner, MESSAGES_PER_HOUR.attempts)

    const refused = await ask('One question too many')

    expect(refused).toMatchObject({ outcome: 'rateLimited' })
    expect(refused.outcome === 'rateLimited' && refused.retryAfterSeconds).toBeGreaterThan(0)
  })

  it('has nothing asked of the model and nothing written down for the one too many', async () => {
    await countQuestionsAgainst(owner, MESSAGES_PER_HOUR.attempts)

    await ask('One question too many')

    expect(generateGroundedAnswerStub).not.toHaveBeenCalled()
    expect(await getConversationInNotebookOwnedBy(owner, notebookId)).toEqual([])
  })

  it('lets the last question an hour allows through, without which the refusal proves nothing', async () => {
    await countQuestionsAgainst(owner, MESSAGES_PER_HOUR.attempts - 1)

    expect(await ask('The last question this hour allows')).toMatchObject({ outcome: 'answered' })
  })

  it('is spent by a question that was answered', async () => {
    await ask('Who built them?')

    expect(await questionsCountedAgainst(owner)).toBe(1)
  })

  it('is spent by a question the model was asked and failed to answer', async () => {
    // The call was made and paid for whether or not an answer came back, which is what the
    // allowance is a limit on - so it is not given back the way one that reached nothing is.
    generateGroundedAnswerStub.mockRejectedValue(new Error('the model was unreachable'))

    expect(await ask('Who built them?')).toEqual({ outcome: 'couldNotBeAnswered' })
    expect(await questionsCountedAgainst(owner)).toBe(1)
  })

  it('is not spent on a notebook that is not the asker’s, which the model was never asked about', async () => {
    const anotherUser = await createTestAccount('another-user', testDomain)
    const theirs = await notebookReadyToAnswer(anotherUser, 'Their notebook')

    expect(await ask('Who built them?', theirs)).toEqual({ outcome: 'noSuchNotebook' })
    expect(await questionsCountedAgainst(owner)).toBe(0)
  })

  it('is not spent on a notebook with nothing indexed to answer from', async () => {
    const empty = await createNotebookOwnedBy(owner, 'An empty notebook')

    expect(await ask('Who built them?', empty.id)).toEqual({ outcome: 'noReadySource' })
    expect(await questionsCountedAgainst(owner)).toBe(0)
  })
})

/** The window the limit is counting in right now, which is the one a question lands in. */
function currentWindowStart(): Date {
  return new Date(Math.floor(Date.now() / MESSAGES_PER_HOUR.windowMs) * MESSAGES_PER_HOUR.windowMs)
}

async function questionsCountedAgainst(subject: string): Promise<number> {
  const counter = await prisma.rateLimitCounter.findUnique({
    where: {
      scope_subject_windowStart: {
        scope: MESSAGES_PER_HOUR.scope,
        subject,
        windowStart: currentWindowStart(),
      },
    },
  })

  return counter?.attempts ?? 0
}

/** Spends a subject's allowance without asking the questions, which cost money to answer. */
async function countQuestionsAgainst(subject: string, attempts: number): Promise<void> {
  await prisma.rateLimitCounter.create({
    data: {
      scope: MESSAGES_PER_HOUR.scope,
      subject,
      windowStart: currentWindowStart(),
      attempts,
    },
  })
}

describe('what the model says its answer was grounded in', () => {
  /** The citations on the answer, as the asker is handed them and as they were written down. */
  async function citationsOnTheAnswer(inNotebook = notebookId) {
    const conversation = await getConversationInNotebookOwnedBy(owner, inNotebook)

    return conversation?.find(({ author }) => author === 'ASSISTANT')?.citations ?? []
  }

  async function indexedSourceIn(inNotebook: string, title: string): Promise<string> {
    const added = await createSourceInNotebookOwnedBy(owner, inNotebook, {
      title,
      kind: 'PDF',
    })

    if (!added.created) throw new Error('the notebook would not take another source')

    await recordSourceIndexed(owner, added.source.id, `documents/${added.source.id}`)

    return added.source.id
  }

  it('is written down with the answer, as a citation on the turn that carries it', async () => {
    const sourceId = await indexedSourceIn(notebookId, 'Frontinus.pdf')
    generateGroundedAnswerStub.mockResolvedValue(
      anAnswer('Of tufa.', [
        aGroundingIn(sourceId, {
          citedText: 'courses of tufa',
          pageNumber: 16,
          startIndex: 3,
          endIndex: 8,
        }),
      ]),
    )

    await ask('What were they built of?')

    expect(await citationsOnTheAnswer()).toEqual([
      {
        id: expect.any(String),
        source: { id: sourceId, title: 'Frontinus.pdf', kind: 'PDF' },
        pageNumber: 16,
        citedText: 'courses of tufa',
        startIndex: 3,
        endIndex: 8,
      },
    ])
  })

  it('resolves to a source by the display name its document carries and by nothing else', async () => {
    // Two sources of one notebook under one filename, which is the case a title cannot tell
    // apart: the display name a document was uploaded under is the source's own id, and it is
    // the only thing a grounding carries that names anything on this side at all.
    const [first, second] = [
      await indexedSourceIn(notebookId, 'Aqueducts.pdf'),
      await indexedSourceIn(notebookId, 'Aqueducts.pdf'),
    ]
    generateGroundedAnswerStub.mockResolvedValue(
      anAnswer('Of tufa, and of brick.', [
        aGroundingIn(second, { citedText: 'of brick', endIndex: 22 }),
        aGroundingIn(first, { citedText: 'of tufa', endIndex: 8 }),
      ]),
    )

    await ask('What were they built of?')

    const resolved = (await citationsOnTheAnswer()).map(({ source, citedText }) => [
      source?.id,
      citedText,
    ])

    expect(resolved).toEqual([
      [first, 'of tufa'],
      [second, 'of brick'],
    ])
  })

  it('grounds nothing when the display name it names is no source of this notebook', async () => {
    const theirNotebook = await notebookReadyToAnswer(owner, 'Their other notebook')
    const theirSource = await indexedSourceIn(theirNotebook, 'Somewhere else.pdf')
    generateGroundedAnswerStub.mockResolvedValue(
      anAnswer('Of tufa.', [
        aGroundingIn(theirSource),
        aGroundingIn('nothing this notebook holds'),
      ]),
    )

    await ask('What were they built of?')

    expect(await citationsOnTheAnswer()).toEqual([])
  })

  it('is nothing at all when the model grounded its answer in nothing', async () => {
    await ask('Who built them?')

    expect(await citationsOnTheAnswer()).toEqual([])
  })
})
