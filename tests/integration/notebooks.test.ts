import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as createNotebookRoute } from '@/app/api/notebooks/route'
import { issueSession } from '@/lib/auth/session'
import { createFileSearchStore } from '@/lib/gemini/fileSearchStore'
import {
  createNotebookOwnedBy,
  getNotebookOwnedBy,
  getNotebooksOwnedBy,
  type Notebook,
} from '@/lib/notebooks/notebookStore'
import { createTestAccount, removeTestAccounts } from './testAccounts'

// Stubbed although nothing on this path calls it: what is under test is whether the call is
// made at all, and an unmocked client throws, which would fail these tests for a reason that
// has nothing to do with the question.
vi.mock('@/lib/gemini/fileSearchStore', () => ({ createFileSearchStore: vi.fn() }))

const createFileSearchStoreStub = vi.mocked(createFileSearchStore)

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@notebooks-test.invalid'

let owner = ''
let anotherUser = ''

const accountFor = (name: string) => createTestAccount(name, testDomain)
const removeTestData = () => removeTestAccounts(testDomain)

beforeEach(async () => {
  createFileSearchStoreStub.mockReset()
  // The real one answers with a name, and a stub answering with nothing is a stub whose answer
  // a write would silently drop - leaving the column null and this file green against the very
  // path it is here to catch.
  createFileSearchStoreStub.mockResolvedValue('fileSearchStores/a-store-this-path-never-makes')
  await removeTestData()
  owner = await accountFor('owner')
  anotherUser = await accountFor('another-user')
})

afterEach(removeTestData)

describe('a notebook someone creates', () => {
  it('is theirs, and is on the list they see', async () => {
    const created = await createNotebookOwnedBy(owner, 'Roman aqueducts')

    expect(created.title).toBe('Roman aqueducts')
    expect(await getNotebooksOwnedBy(owner)).toEqual([
      { id: created.id, title: 'Roman aqueducts', sourceCount: 0 },
    ])
  })

  it('carries what a notebook is outside the module that stores it, and nothing more', async () => {
    const created = await createNotebookOwnedBy(owner, 'Roman aqueducts')

    // The owner id is not among them: the caller supplied it, so handing it back says nothing,
    // and a field nobody outside needs is a field that can be rendered by accident.
    expect(Object.keys(created).sort()).toEqual([
      'createdAt',
      'fileSearchStoreName',
      'id',
      'title',
    ])
  })

  it('has no File Search store, which is a thing only a source it has yet to hold would need', async () => {
    const created = await createNotebookOwnedBy(owner, 'Roman aqueducts')

    expect(created.fileSearchStoreName).toBeNull()
    expect((await getNotebookOwnedBy(owner, created.id))?.fileSearchStoreName).toBeNull()
  })

  it('can be reached again by its id, by the user who owns it', async () => {
    const created = await createNotebookOwnedBy(owner, 'Roman aqueducts')

    expect(await getNotebookOwnedBy(owner, created.id)).toEqual(created)
  })

  it('is at the top of the list, above the ones made before it', async () => {
    await createNotebookOwnedBy(owner, 'Roman roads')
    await createNotebookOwnedBy(owner, 'Roman aqueducts')
    await createNotebookOwnedBy(owner, 'Roman baths')

    const mine = await getNotebooksOwnedBy(owner)

    expect(mine.map((notebook) => notebook.title)).toEqual([
      'Roman baths',
      'Roman aqueducts',
      'Roman roads',
    ])
  })
})

describe("a notebook belonging to somebody else", () => {
  let theirs: Notebook

  beforeEach(async () => {
    theirs = await createNotebookOwnedBy(anotherUser, "somebody else's notebook")
  })

  it('is not on the list, however many of them there are', async () => {
    await createNotebookOwnedBy(owner, 'Roman aqueducts')

    const mine = await getNotebooksOwnedBy(owner)

    expect(mine.map((notebook) => notebook.title)).toEqual(['Roman aqueducts'])
  })

  it('is not found by its id either, which is the whole of what holding the id buys', async () => {
    expect(await getNotebookOwnedBy(owner, theirs.id)).toBeNull()
  })
})

describe('a notebook created through the route a browser posts to', () => {
  it('reaches Gemini for no store on the way in, only a source it has yet to hold needing one', async () => {
    const session = await issueSession(owner)

    const response = await createNotebookRoute(
      new NextRequest('https://notebooklm.example/api/notebooks', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `session=${encodeURIComponent(session)}`,
        },
        body: JSON.stringify({ title: 'Roman aqueducts' }),
      }),
    )

    expect(response.status).toBe(201)

    const { notebookId } = (await response.json()) as { notebookId: string }

    // The two halves of one thing: an empty notebook names no store, and none was created for
    // it to name. Reading the column alone would pass just as well against a store made and
    // thrown away, which is the external call this path is meant not to have; asserting the
    // call alone would pass against a name written by whoever else is on the way in.
    expect((await getNotebookOwnedBy(owner, notebookId))?.fileSearchStoreName).toBeNull()
    expect(createFileSearchStoreStub).not.toHaveBeenCalled()
  })
})
