import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPastedTextSourceFromBrowser } from './addPastedTextSourceFromBrowser'

const pasted = { title: 'Aqueduct maintenance', body: 'The arches were laid in courses.' }

const fetchStub = vi.fn()

beforeEach(() => {
  fetchStub.mockReset()
  vi.stubGlobal('fetch', fetchStub)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const answering = (status: number, body: unknown) =>
  fetchStub.mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  )

describe('adding a pasted-text source from the browser', () => {
  it('asks the notebook it names, and sends what was pasted', async () => {
    answering(202, { sourceId: 'the-new-source' })

    await addPastedTextSourceFromBrowser('aqueducts', pasted)

    expect(fetchStub).toHaveBeenCalledWith('/api/notebooks/aqueducts/sources', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(pasted),
    })
  })

  it('escapes the notebook id, which arrives from a route segment rather than from us', async () => {
    answering(202, { sourceId: 'the-new-source' })

    await addPastedTextSourceFromBrowser('a notebook/../elsewhere', pasted)

    expect(fetchStub.mock.calls[0][0]).toBe('/api/notebooks/a%20notebook%2F..%2Felsewhere/sources')
  })

  it('reports the source that was added', async () => {
    answering(202, { sourceId: 'the-new-source' })

    await expect(addPastedTextSourceFromBrowser('aqueducts', pasted)).resolves.toEqual({
      added: true,
      sourceId: 'the-new-source',
    })
  })
})

describe('a pasted-text source the application refused', () => {
  it('is reported in the words the application chose, which were meant for a reader', async () => {
    answering(409, { message: 'A notebook holds at most 20 sources.' })

    await expect(addPastedTextSourceFromBrowser('aqueducts', pasted)).resolves.toEqual({
      added: false,
      message: 'A notebook holds at most 20 sources.',
    })
  })
})

describe('a pasted-text source nothing answered about', () => {
  it.each([
    ['the request never arrived', () => fetchStub.mockRejectedValue(new Error('offline'))],
    ['something answered that was not the application', () => answering(502, 'a gateway said no')],
    ['the answer carried no source and no reason', () => answering(202, {})],
  ])('is reported as something to try again: %s', async (_case, answer) => {
    answer()

    await expect(addPastedTextSourceFromBrowser('aqueducts', pasted)).resolves.toEqual({
      added: false,
      message: 'The source could not be added. Try again in a moment.',
    })
  })
})
