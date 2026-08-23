import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearConversationInNotebookOwnedBy,
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  getConversationInNotebookOwnedBy,
  getNotebookToQuestionOwnedBy,
  getSourcesInNotebookOwnedBy,
  recordAnsweredQuestionInNotebookOwnedBy,
  recordSourceIndexed,
  type ConversationTurn,
} from '@/lib/notebooks/notebookStore'
import { prisma } from '@/lib/db/prismaClient'
import { createTestAccount, removeTestAccounts } from './testAccounts'

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@conversation-test.invalid'

let owner = ''
let anotherUser = ''
let notebookId = ''

const askAndAnswer = (ownerId: string, inNotebook: string, question: string, answer: string) =>
  recordAnsweredQuestionInNotebookOwnedBy(ownerId, inNotebook, { question, answer, citations: [] })

/** A source of the notebook, so that an answer has something of its own to be grounded in. */
async function sourceCitedIn(inNotebook: string): Promise<string> {
  const added = await createSourceInNotebookOwnedBy(owner, inNotebook, {
    title: 'Aqueduct maintenance',
    kind: 'TEXT',
    textBody: 'The arches were laid in courses of tufa.',
  })

  if (!added.created) throw new Error('the notebook would not take a source')

  return added.source.id
}

const saidBy = (turns: ConversationTurn[] | null) =>
  turns?.map(({ author, body }) => [author, body])

beforeEach(async () => {
  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  anotherUser = await createTestAccount('another-user', testDomain)
  notebookId = (await createNotebookOwnedBy(owner, 'Roman aqueducts')).id
})

describe('a question that was answered', () => {
  it('is written down as both turns at once, the asking and the answer', async () => {
    const written = await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')

    expect(saidBy(written)).toEqual([
      ['USER', 'Who built them?'],
      ['ASSISTANT', 'Roman engineers.'],
    ])
  })

  it('is on the conversation that notebook holds, oldest turn first', async () => {
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')
    await askAndAnswer(owner, notebookId, 'How long did it take?', 'A little over a decade.')

    expect(saidBy(await getConversationInNotebookOwnedBy(owner, notebookId))).toEqual([
      ['USER', 'Who built them?'],
      ['ASSISTANT', 'Roman engineers.'],
      ['USER', 'How long did it take?'],
      ['ASSISTANT', 'A little over a decade.'],
    ])
  })

  it('carries onto that conversation what a reader is shown of it, and nothing else at all', async () => {
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')

    const conversation = await getConversationInNotebookOwnedBy(owner, notebookId)

    // The conversation is what leaves the server for a browser, so its fields are named one by
    // one rather than taken from the row wholesale - and nothing a column added later brings.
    expect(Object.keys(conversation?.[0] ?? {}).sort()).toEqual([
      'author',
      'body',
      'citations',
      'id',
    ])
  })
})

describe('the two turns of one exchange', () => {
  it('are written at one moment, so no other exchange can land between them', async () => {
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')

    const [asked, answer] = await prisma.message.findMany({
      where: { notebookId },
      orderBy: { author: 'asc' },
    })

    // The moment is the exchange's rather than each turn's, and that is what keeps a pair a
    // pair: two questions asked at once from two tabs are answered seconds apart, and turns
    // stamped when they were each said would come back as two questions followed by two
    // answers, with nothing to say which answered which - to the reader, and to the model that
    // is handed the conversation with the next question.
    expect(asked.createdAt).toEqual(answer.createdAt)
  })

  it('are one write, so a failure partway through leaves the conversation empty', async () => {
    // A NUL byte is the one character a Postgres text column cannot hold, and an answer goes to
    // the database unchecked where a question is checked long before it gets this far - so the
    // second of the two writes fails with the question already written. It is where the failure
    // lands that stands in for the transaction, not the NUL itself: refuse a NUL in an answer
    // before it is written, or write the answer first, and the call fails having written nothing
    // down, so an empty conversation afterwards means nothing and this test exercises nothing.
    // Either change owes it another failure that strands a question. Matching the database's own
    // complaint is what makes the first of the two go red here rather than quietly green.
    await expect(
      askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.\u0000'),
    ).rejects.toThrow(/0x00/)

    // Not a question left sitting on its own: the conversation is append-only and the only
    // removal there is takes it whole, so a stranded question could never be taken back out -
    // and every later question is handed the whole conversation, model included.
    expect(await getConversationInNotebookOwnedBy(owner, notebookId)).toEqual([])
  })

  it('read back in the order they were said, though they share that moment', async () => {
    // Written the wrong way round on purpose: with nothing but the moment to go on, the order
    // they come back in is the order the database happens to hold them in.
    const writtenAt = new Date('2026-08-21T09:00:00.000Z')
    await prisma.message.createMany({
      data: [
        { notebookId, author: 'ASSISTANT', body: 'Roman engineers.', createdAt: writtenAt },
        { notebookId, author: 'USER', body: 'Who built them?', createdAt: writtenAt },
      ],
    })

    expect(saidBy(await getConversationInNotebookOwnedBy(owner, notebookId))).toEqual([
      ['USER', 'Who built them?'],
      ['ASSISTANT', 'Roman engineers.'],
    ])
  })
})

describe('a question asked of a notebook that is not the asker’s', () => {
  it('is not written down at all, and says so rather than saying whose the notebook is', async () => {
    const theirs = await createNotebookOwnedBy(anotherUser, 'Their notebook')

    expect(await askAndAnswer(owner, theirs.id, 'Who built them?', 'Roman engineers.')).toBeNull()
    expect(await getConversationInNotebookOwnedBy(anotherUser, theirs.id)).toEqual([])
  })
})

describe('the conversation in a notebook that is not the reader’s', () => {
  it('is nothing at all, which is a different answer from a conversation with nothing in it', async () => {
    const theirs = await createNotebookOwnedBy(anotherUser, 'Their notebook')

    expect(await getConversationInNotebookOwnedBy(owner, theirs.id)).toBeNull()
    expect(await getConversationInNotebookOwnedBy(owner, notebookId)).toEqual([])
  })
})

describe('a notebook a question is about to be put to', () => {
  it('carries the store its answer must come from, what is ready, and what was said before', async () => {
    const source = await createSourceInNotebookOwnedBy(owner, notebookId, {
      title: 'Aqueduct maintenance',
      kind: 'TEXT',
      textBody: 'The arches were laid in courses.',
    })

    if (!source.created) throw new Error('the owner could not be given a source')

    await recordSourceIndexed(owner, source.source.id, 'documents/aqueducts-1')
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')

    // All of it in one look at the notebook, so nothing that is answered for here can disagree
    // with anything else about whether the notebook was there at the moment it was asked about.
    expect(await getNotebookToQuestionOwnedBy(owner, notebookId)).toEqual({
      fileSearchStoreName: null,
      readySources: 1,
      // Without the citations a reader is shown: what goes back to the model is what was said.
      conversation: [
        { author: 'USER', body: 'Who built them?' },
        { author: 'ASSISTANT', body: 'Roman engineers.' },
      ],
    })
  })

  it('counts only the sources that are ready, not the ones still on their way in', async () => {
    const source = await createSourceInNotebookOwnedBy(owner, notebookId, {
      title: 'Arch construction',
      kind: 'TEXT',
      textBody: 'Voussoirs were cut to a template.',
    })

    if (!source.created) throw new Error('the owner could not be given a source')

    expect(await getNotebookToQuestionOwnedBy(owner, notebookId)).toMatchObject({
      readySources: 0,
    })
  })

  it('is nothing at all when the notebook is not the asker’s', async () => {
    const theirs = await createNotebookOwnedBy(anotherUser, 'Their notebook')

    expect(await getNotebookToQuestionOwnedBy(owner, theirs.id)).toBeNull()
  })
})

describe('clearing a notebook’s conversation', () => {
  it('takes every turn of it away, leaving a notebook with nothing said in it', async () => {
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')

    await clearConversationInNotebookOwnedBy(owner, notebookId)

    expect(await getConversationInNotebookOwnedBy(owner, notebookId)).toEqual([])
  })

  it('takes the citations with the turns they hung off, leaving none behind', async () => {
    const sourceId = await sourceCitedIn(notebookId)
    await recordAnsweredQuestionInNotebookOwnedBy(owner, notebookId, {
      question: 'What were they built of?',
      answer: 'Of tufa, laid in courses.',
      citations: [
        { sourceId, pageNumber: null, citedText: 'courses of tufa', startIndex: 0, endIndex: 24 },
      ],
    })

    expect(await prisma.citation.count({ where: { sourceId } })).toBe(1)

    await clearConversationInNotebookOwnedBy(owner, notebookId)

    expect(await prisma.citation.count({ where: { sourceId } })).toBe(0)
  })

  it('is the named notebook’s conversation alone, not everything its owner has ever asked', async () => {
    const another = await createNotebookOwnedBy(owner, 'Roman roads')
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')
    await askAndAnswer(owner, another.id, 'How wide were they?', 'Around four metres.')

    await clearConversationInNotebookOwnedBy(owner, notebookId)

    expect(saidBy(await getConversationInNotebookOwnedBy(owner, another.id))).toEqual([
      ['USER', 'How wide were they?'],
      ['ASSISTANT', 'Around four metres.'],
    ])
  })

  it('refuses to run at all without a notebook named, rather than emptying every one', async () => {
    // A filter value that is not there is no filter at all in the query builder, so a missing id
    // would otherwise widen the delete to every message its owner has ever written down - and
    // answer that the clearing went well.
    const another = await createNotebookOwnedBy(owner, 'Roman roads')
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')
    await askAndAnswer(owner, another.id, 'How wide were they?', 'Around four metres.')

    await expect(
      clearConversationInNotebookOwnedBy(owner, undefined as unknown as string),
    ).rejects.toThrow()
    expect(saidBy(await getConversationInNotebookOwnedBy(owner, notebookId))).toHaveLength(2)
    expect(saidBy(await getConversationInNotebookOwnedBy(owner, another.id))).toHaveLength(2)
  })

  it('leaves the sources where they are, which is what the next question is answered from', async () => {
    const sourceId = await sourceCitedIn(notebookId)
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')

    await clearConversationInNotebookOwnedBy(owner, notebookId)

    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toMatchObject([{ id: sourceId }])
  })
})

describe('clearing the conversation of a notebook that is not the clearer’s', () => {
  it('says there is no such notebook rather than whose it is, and clears nothing', async () => {
    await askAndAnswer(owner, notebookId, 'Who built them?', 'Roman engineers.')

    expect(await clearConversationInNotebookOwnedBy(anotherUser, notebookId)).toBe(false)
    expect(saidBy(await getConversationInNotebookOwnedBy(owner, notebookId))).toEqual([
      ['USER', 'Who built them?'],
      ['ASSISTANT', 'Roman engineers.'],
    ])
  })
})
