import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { publishSourceForIngestion } from '@/lib/ingestion/ingestionQueue'
import { prisma } from '@/lib/db/prismaClient'
import {
  createNotebookOwnedBy,
  getSourcesInNotebookOwnedBy,
  MAXIMUM_SOURCES_PER_NOTEBOOK,
} from '@/lib/notebooks/notebookStore'
import { addPastedTextSourceToNotebook } from '@/lib/sources/addPastedTextSourceToNotebook'
import { SOURCE_ADDITIONS_PER_DAY } from '@/lib/sources/addSourceToNotebook'
import { addUploadedPdfSourceToNotebook } from '@/lib/sources/addUploadedPdfSourceToNotebook'
import { createTestAccount, removeTestAccounts } from './testAccounts'

// The queue is the one thing here with no local half: publishing is what the source's own row
// and the counter behind it are for, so what is asserted is that it was asked to.
vi.mock('@/lib/ingestion/ingestionQueue', () => ({ publishSourceForIngestion: vi.fn() }))

const publishSourceForIngestionStub = vi.mocked(publishSourceForIngestion)

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@add-source-test.invalid'

let owner = ''
let notebookId = ''

const pasted = (title: string) => ({ title, body: 'The arches were laid in courses.' })

const addPastedText = (ownerId: string, toNotebook: string, title: string) =>
  addPastedTextSourceToNotebook(ownerId, toNotebook, pasted(title))

async function forgetEveryCountedAddition(): Promise<void> {
  await prisma.rateLimitCounter.deleteMany({ where: { scope: SOURCE_ADDITIONS_PER_DAY.scope } })
}

beforeEach(async () => {
  publishSourceForIngestionStub.mockReset()
  await removeTestAccounts(testDomain)
  await forgetEveryCountedAddition()
  owner = await createTestAccount('owner', testDomain)
  notebookId = (await createNotebookOwnedBy(owner, 'Roman aqueducts')).id
})

afterEach(async () => {
  await removeTestAccounts(testDomain)
  await forgetEveryCountedAddition()
})

describe('a pasted-text source somebody adds', () => {
  it('is added to their notebook, waiting for a delivery nobody has attempted yet', async () => {
    const addition = await addPastedText(owner, notebookId, 'Aqueduct maintenance')

    expect(addition).toMatchObject({ outcome: 'added' })
    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toMatchObject([
      { title: 'Aqueduct maintenance', kind: 'TEXT', status: 'PENDING' },
    ])
  })

  it('is published for ingestion under the id it was given, and its owner', async () => {
    const addition = await addPastedText(owner, notebookId, 'Aqueduct maintenance')

    expect(addition).toMatchObject({ outcome: 'added' })
    expect(publishSourceForIngestionStub).toHaveBeenCalledWith({
      ownerId: owner,
      sourceId: addition.outcome === 'added' ? addition.sourceId : '',
    })
  })

  it('keeps what was pasted, since the search index will never read it back out', async () => {
    const addition = await addPastedText(owner, notebookId, 'Aqueduct maintenance')

    const stored = await prisma.source.findFirstOrThrow({ where: { notebookId } })

    expect(stored.textBody).toBe('The arches were laid in courses.')
    expect(addition).toMatchObject({ outcome: 'added' })
  })
})

describe('a pasted-text source added to a notebook that is not the adder’s', () => {
  it('is refused as a notebook that is not there, and nothing is published', async () => {
    const anotherUser = await createTestAccount('another-user', testDomain)
    const theirs = await createNotebookOwnedBy(anotherUser, 'Their notebook')

    expect(await addPastedText(owner, theirs.id, 'Aqueducts')).toEqual({
      outcome: 'noSuchNotebook',
    })
    expect(publishSourceForIngestionStub).not.toHaveBeenCalled()
    expect(await getSourcesInNotebookOwnedBy(anotherUser, theirs.id)).toEqual([])
  })

  it('does not spend the adder’s daily allowance on a notebook nothing was added to', async () => {
    const theirs = await createNotebookOwnedBy(
      await createTestAccount('another-user', testDomain),
      'Their notebook',
    )

    await addPastedText(owner, theirs.id, 'Aqueducts')

    expect(await additionsCountedAgainst(owner)).toBe(0)
  })
})

describe('a PDF somebody is about to upload', () => {
  const addPdf = (ownerId: string, toNotebook: string, filename = 'aqueducts.pdf') =>
    addUploadedPdfSourceToNotebook(ownerId, toNotebook, filename)

  it('is created in their notebook under its filename, waiting for the file itself', async () => {
    const addition = await addPdf(owner, notebookId)

    expect(addition).toMatchObject({ outcome: 'added' })
    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toMatchObject([
      { title: 'aqueducts.pdf', kind: 'PDF', status: 'PENDING' },
    ])
  })

  it('is not published for ingestion, because no byte of it has been stored yet', async () => {
    await addPdf(owner, notebookId)

    expect(publishSourceForIngestionStub).not.toHaveBeenCalled()
  })

  it('is refused on a notebook that is not theirs, and no row is created for it', async () => {
    const anotherUser = await createTestAccount('another-user', testDomain)
    const theirs = await createNotebookOwnedBy(anotherUser, 'Their notebook')

    expect(await addPdf(owner, theirs.id)).toEqual({ outcome: 'noSuchNotebook' })
    expect(await getSourcesInNotebookOwnedBy(anotherUser, theirs.id)).toEqual([])
  })

  it('is refused once the day’s allowance is spent, before any row is created', async () => {
    await countAdditionsAgainst(owner, SOURCE_ADDITIONS_PER_DAY.attempts)

    expect(await addPdf(owner, notebookId)).toMatchObject({ outcome: 'rateLimited' })
    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toEqual([])
  })

  it('counts against the same day’s allowance a pasted source does', async () => {
    await addPdf(owner, notebookId)

    expect(await additionsCountedAgainst(owner)).toBe(1)
  })
})

describe('a pasted-text source added to a notebook that is already full', () => {
  beforeEach(async () => {
    for (let added = 0; added < MAXIMUM_SOURCES_PER_NOTEBOOK; added++) {
      await addPastedText(owner, notebookId, `Source ${added}`)
    }
    publishSourceForIngestionStub.mockReset()
  })

  it('is refused, and nothing is published for a source that was never created', async () => {
    expect(await addPastedText(owner, notebookId, 'One too many')).toEqual({
      outcome: 'notebookIsFull',
    })
    expect(publishSourceForIngestionStub).not.toHaveBeenCalled()
  })

  it('does not spend a day’s allowance on a source the notebook had no room for', async () => {
    const spentBefore = await additionsCountedAgainst(owner)

    await addPastedText(owner, notebookId, 'One too many')

    expect(await additionsCountedAgainst(owner)).toBe(spentBefore)
  })
})

describe('a user who has added sources all day', () => {
  // Spelt out rather than read off the constant, which every other test in this file does: a
  // limit tested only against itself is a limit that agrees with whatever it is changed to.
  it('has had fifty of them, which is the day’s allowance', () => {
    expect(SOURCE_ADDITIONS_PER_DAY.attempts).toBe(50)
  })

  it('is refused the fifty-first, with a moment at which they may try again', async () => {
    await countAdditionsAgainst(owner, SOURCE_ADDITIONS_PER_DAY.attempts)

    const refused = await addPastedText(owner, notebookId, 'One too many today')

    expect(refused).toMatchObject({ outcome: 'rateLimited' })
    expect(refused.outcome === 'rateLimited' && refused.retryAfterSeconds).toBeGreaterThan(0)
    expect(refused.outcome === 'rateLimited' && refused.resetsAt.getTime()).toBeGreaterThan(
      Date.now(),
    )
  })

  it('has nothing done on their behalf once refused: no source, and nothing published', async () => {
    await countAdditionsAgainst(owner, SOURCE_ADDITIONS_PER_DAY.attempts)

    await addPastedText(owner, notebookId, 'One too many today')

    expect(await getSourcesInNotebookOwnedBy(owner, notebookId)).toEqual([])
    expect(publishSourceForIngestionStub).not.toHaveBeenCalled()
  })

  it('is still allowed the fiftieth, so the limit is the number it says it is', async () => {
    await countAdditionsAgainst(owner, SOURCE_ADDITIONS_PER_DAY.attempts - 1)

    expect(await addPastedText(owner, notebookId, 'The last one today')).toMatchObject({
      outcome: 'added',
    })
  })

  it('is counted apart from anybody else, who may still add their own', async () => {
    await countAdditionsAgainst(owner, SOURCE_ADDITIONS_PER_DAY.attempts)
    const anotherUser = await createTestAccount('another-user', testDomain)
    const theirNotebook = await createNotebookOwnedBy(anotherUser, 'Their notebook')

    expect(await addPastedText(anotherUser, theirNotebook.id, 'Theirs')).toMatchObject({
      outcome: 'added',
    })
  })
})

/** The window the limit is counting in right now, which is the one an addition lands in. */
function currentWindowStart(): Date {
  return new Date(Math.floor(Date.now() / SOURCE_ADDITIONS_PER_DAY.windowMs) * SOURCE_ADDITIONS_PER_DAY.windowMs)
}

async function additionsCountedAgainst(subject: string): Promise<number> {
  const counter = await prisma.rateLimitCounter.findUnique({
    where: {
      scope_subject_windowStart: {
        scope: SOURCE_ADDITIONS_PER_DAY.scope,
        subject,
        windowStart: currentWindowStart(),
      },
    },
  })

  return counter?.attempts ?? 0
}

/** Spends a subject's allowance without adding the sources, which no notebook would hold. */
async function countAdditionsAgainst(subject: string, attempts: number): Promise<void> {
  await prisma.rateLimitCounter.create({
    data: {
      scope: SOURCE_ADDITIONS_PER_DAY.scope,
      subject,
      windowStart: currentWindowStart(),
      attempts,
    },
  })
}
