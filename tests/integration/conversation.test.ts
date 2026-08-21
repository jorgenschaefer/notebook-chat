import { beforeEach, describe, expect, it } from 'vitest'
import {
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  getConversationInNotebookOwnedBy,
  getNotebookToQuestionOwnedBy,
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
