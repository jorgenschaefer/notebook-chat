import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNotebookFromBrowser } from './createNotebookFromBrowser'

const fetchStub = vi.fn()

beforeEach(() => {
  fetchStub.mockReset()
  vi.stubGlobal('fetch', fetchStub)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('creating a notebook from the browser', () => {
  it('asks the notebooks route for one under the title that was typed', async () => {
    fetchStub.mockResolvedValue(Response.json({ notebookId: 'the-new-notebook' }, { status: 201 }))

    await createNotebookFromBrowser('Roman aqueducts')

    expect(fetchStub).toHaveBeenCalledWith('/api/notebooks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Roman aqueducts' }),
    })
  })

  it('carries back the id of the notebook that was created', async () => {
    fetchStub.mockResolvedValue(Response.json({ notebookId: 'the-new-notebook' }, { status: 201 }))

    await expect(createNotebookFromBrowser('Roman aqueducts')).resolves.toEqual({
      created: true,
      notebookId: 'the-new-notebook',
    })
  })

  it('carries back the reason the route gave for refusing', async () => {
    fetchStub.mockResolvedValue(
      Response.json({ message: 'Give the notebook a title.' }, { status: 400 }),
    )

    await expect(createNotebookFromBrowser('   ')).resolves.toEqual({
      created: false,
      message: 'Give the notebook a title.',
    })
  })

  it('says something a reader can act on when the request never reached the route', async () => {
    fetchStub.mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(createNotebookFromBrowser('Roman aqueducts')).resolves.toEqual({
      created: false,
      message: 'The notebook could not be created. Try again in a moment.',
    })
  })

  it('says something a reader can act on when the route answers with no reason at all', async () => {
    fetchStub.mockResolvedValue(new Response('<html>a gateway error</html>', { status: 502 }))

    await expect(createNotebookFromBrowser('Roman aqueducts')).resolves.toEqual({
      created: false,
      message: 'The notebook could not be created. Try again in a moment.',
    })
  })

  it('says the same when the route refuses but names an id anyway', async () => {
    fetchStub.mockResolvedValue(Response.json({ notebookId: 'not-yours' }, { status: 403 }))

    await expect(createNotebookFromBrowser('Roman aqueducts')).resolves.toEqual({
      created: false,
      message: 'The notebook could not be created. Try again in a moment.',
    })
  })

  it('says the same when the route answers success with no id in it', async () => {
    fetchStub.mockResolvedValue(Response.json({}, { status: 201 }))

    await expect(createNotebookFromBrowser('Roman aqueducts')).resolves.toEqual({
      created: false,
      message: 'The notebook could not be created. Try again in a moment.',
    })
  })
})
