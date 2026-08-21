import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/db/prismaClient'
import {
  createNotebookOwnedBy,
  createSourceInNotebookOwnedBy,
  getConversationInNotebookOwnedBy,
  getSourceTextOwnedBy,
  recordAnsweredQuestionInNotebookOwnedBy,
  type Citation,
  type CitationToRecord,
  type SourceDraft,
} from '@/lib/notebooks/notebookStore'
import { createTestAccount, removeTestAccounts } from './testAccounts'

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@citations-test.invalid'

const THE_PASTED_BODY = 'The arches of the Aqua Claudia were laid in courses of tufa.'

let owner = ''
let anotherUser = ''
let notebookId = ''
let textSourceId = ''
let pdfSourceId = ''

async function sourceIn(ownerId: string, inNotebook: string, draft: SourceDraft): Promise<string> {
  const added = await createSourceInNotebookOwnedBy(ownerId, inNotebook, draft)

  if (!added.created) throw new Error('the notebook would not take another source')

  return added.source.id
}

const aCitation = (overrides: Partial<CitationToRecord> = {}): CitationToRecord => ({
  sourceId: textSourceId,
  pageNumber: null,
  citedText: 'laid in courses of tufa',
  startIndex: 0,
  endIndex: 24,
  ...overrides,
})

async function answerWith(citations: CitationToRecord[], inNotebook = notebookId, asUser = owner) {
  return recordAnsweredQuestionInNotebookOwnedBy(asUser, inNotebook, {
    question: 'What were they built of?',
    answer: 'Of tufa, laid in courses.',
    citations,
  })
}

/** The citations on the assistant's turn, as a reader of the conversation is handed them. */
async function citationsOnTheAnswer(inNotebook = notebookId, asUser = owner): Promise<Citation[]> {
  const conversation = await getConversationInNotebookOwnedBy(asUser, inNotebook)
  const answer = conversation?.find(({ author }) => author === 'ASSISTANT')

  return answer?.citations ?? []
}

beforeEach(async () => {
  await removeTestAccounts(testDomain)
  owner = await createTestAccount('owner', testDomain)
  anotherUser = await createTestAccount('another-user', testDomain)
  const notebook = await createNotebookOwnedBy(owner, 'Roman aqueducts')
  notebookId = notebook.id
  textSourceId = await sourceIn(owner, notebookId, {
    title: 'Aqueduct maintenance',
    kind: 'TEXT',
    textBody: THE_PASTED_BODY,
  })
  pdfSourceId = await sourceIn(owner, notebookId, { title: 'Frontinus.pdf', kind: 'PDF' })
})

afterEach(async () => {
  await removeTestAccounts(testDomain)
})

describe('a citation written down with the answer it grounds', () => {
  it('is read back on the answer, resolved to the source it points at', async () => {
    await answerWith([aCitation()])

    expect(await citationsOnTheAnswer()).toEqual([
      {
        id: expect.any(String),
        source: { id: textSourceId, title: 'Aqueduct maintenance', kind: 'TEXT' },
        pageNumber: null,
        citedText: 'laid in courses of tufa',
        startIndex: 0,
        endIndex: 24,
      },
    ])
  })

  it('carries the page it came back with for a source that has pages', async () => {
    await answerWith([aCitation({ sourceId: pdfSourceId, pageNumber: 16 })])

    expect((await citationsOnTheAnswer())[0]).toMatchObject({
      source: { id: pdfSourceId, title: 'Frontinus.pdf', kind: 'PDF' },
      pageNumber: 16,
    })
  })

  it('hangs off the answer rather than the question, which grounds nothing', async () => {
    const turns = await answerWith([aCitation()])

    expect(turns?.map(({ author, citations }) => [author, citations.length])).toEqual([
      ['USER', 0],
      ['ASSISTANT', 1],
    ])
  })

  it('is answered to the asker along with the turns, so they need not be read back', async () => {
    const turns = await answerWith([aCitation()])

    expect(turns?.at(-1)?.citations.map(({ citedText }) => citedText)).toEqual([
      'laid in courses of tufa',
    ])
  })

  it('is read back in the order its marker is met in, whatever order it was written in', async () => {
    const turns = await answerWith([
      aCitation({ citedText: 'third', startIndex: 40, endIndex: 60 }),
      aCitation({ citedText: 'first', startIndex: 0, endIndex: 20 }),
      aCitation({ citedText: 'second', startIndex: 12, endIndex: 20 }),
    ])

    // Both ways it reaches a reader, because the numbering follows the order: the turns handed
    // back to the asker are what the markers are numbered from until the page is reloaded, and
    // the conversation read afterwards is what they are numbered from from then on. The two
    // disagreeing would renumber an answer under a reader who did nothing but refresh.
    const inOrder = ['first', 'second', 'third']

    expect(turns?.at(-1)?.citations.map(({ citedText }) => citedText)).toEqual(inOrder)
    expect((await citationsOnTheAnswer()).map(({ citedText }) => citedText)).toEqual(inOrder)
  })
})

describe('a citation pointing at a source of some other notebook', () => {
  it('is not written down, however the display name it was resolved from was arrived at', async () => {
    const theirNotebook = await createNotebookOwnedBy(anotherUser, "another user's notebook")
    const theirSource = await sourceIn(anotherUser, theirNotebook.id, {
      title: 'Their own notes',
      kind: 'TEXT',
      textBody: 'Nothing of this may be read from over here.',
    })

    await answerWith([aCitation({ sourceId: theirSource }), aCitation()])

    expect((await citationsOnTheAnswer()).map(({ source }) => source?.id)).toEqual([textSourceId])
  })

  it('is not written down when it points at no source at all', async () => {
    await answerWith([aCitation({ sourceId: 'a source nobody has ever added' })])

    expect(await citationsOnTheAnswer()).toEqual([])
  })
})

describe('a citation whose source has since been deleted', () => {
  it('is still there, with the passage it was written down with intact', async () => {
    await answerWith([aCitation({ citedText: 'laid in courses of tufa', pageNumber: null })])

    await prisma.source.delete({ where: { id: textSourceId } })

    expect(await citationsOnTheAnswer()).toEqual([
      {
        id: expect.any(String),
        source: null,
        pageNumber: null,
        citedText: 'laid in courses of tufa',
        startIndex: 0,
        endIndex: 24,
      },
    ])
  })
})

describe("a source's stored text, which is the only copy a citation can be read against", () => {
  it('is answered to the owner of the notebook holding it', async () => {
    expect(await getSourceTextOwnedBy(owner, textSourceId)).toEqual({
      id: textSourceId,
      textBody: THE_PASTED_BODY,
    })
  })

  it('is nothing to anybody else, exactly as a source nobody has ever added is nothing', async () => {
    expect(await getSourceTextOwnedBy(anotherUser, textSourceId)).toBeNull()
    expect(await getSourceTextOwnedBy(owner, 'a source nobody has ever added')).toBeNull()
  })

  it('is nothing for an uploaded PDF, which keeps its bytes and no text of its own', async () => {
    expect(await getSourceTextOwnedBy(owner, pdfSourceId)).toBeNull()
  })
})
