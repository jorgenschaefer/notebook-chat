import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createNotebookOwnedBy,
  getNotebookOwnedBy,
  getNotebooksOwnedBy,
  type Notebook,
} from '@/lib/notebooks/notebookStore'
import { createTestAccount, removeTestAccounts } from './testAccounts'

/** A domain of this file's own: the integration suite runs its files against one database. */
const testDomain = '@notebooks-test.invalid'

let owner = ''
let anotherUser = ''

const accountFor = (name: string) => createTestAccount(name, testDomain)
const removeTestData = () => removeTestAccounts(testDomain)

beforeEach(async () => {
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
