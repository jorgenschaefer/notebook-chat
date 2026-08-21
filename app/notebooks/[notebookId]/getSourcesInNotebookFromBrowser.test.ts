import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getSourcesInNotebookFromBrowser } from './getSourcesInNotebookFromBrowser'

const indexing = {
  id: 'aqueduct-maintenance',
  title: 'Aqueduct maintenance',
  kind: 'TEXT' as const,
  status: 'INDEXING' as const,
  errorMessage: null,
}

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

describe('asking how far a notebook’s sources have got', () => {
  // The signal is what a question that is never answered ends on: a connection left hanging
  // would otherwise be waited for until the tab is closed, and nothing asked after it.
  it('asks the notebook it names, and gives the question a deadline of its own', async () => {
    answering(200, { sources: [indexing] })

    await getSourcesInNotebookFromBrowser('aqueducts')

    expect(fetchStub).toHaveBeenCalledWith('/api/notebooks/aqueducts/sources', {
      signal: expect.any(AbortSignal),
    })
  })

  it('escapes the notebook id, which arrives from a route segment rather than from us', async () => {
    answering(200, { sources: [] })

    await getSourcesInNotebookFromBrowser('a notebook/../elsewhere')

    expect(fetchStub.mock.calls[0][0]).toBe('/api/notebooks/a%20notebook%2F..%2Felsewhere/sources')
  })

  it('reports the sources as they were answered for', async () => {
    answering(200, { sources: [indexing] })

    await expect(getSourcesInNotebookFromBrowser('aqueducts')).resolves.toEqual({
      answered: true,
      sources: [indexing],
    })
  })

  it('reports a notebook holding nothing as holding nothing, not as an answer that failed', async () => {
    answering(200, { sources: [] })

    await expect(getSourcesInNotebookFromBrowser('aqueducts')).resolves.toEqual({
      answered: true,
      sources: [],
    })
  })
})

describe('a question about a notebook’s sources that stumbled', () => {
  it.each([
    ['the request never arrived', () => fetchStub.mockRejectedValue(new Error('offline'))],
    ['the application came apart answering it', () => answering(500, { message: 'Sorry.' })],
    ['the reader is being asked to slow down', () => answering(429, { message: 'Too many.' })],
    ['the answer was not JSON at all', () => fetchStub.mockResolvedValue(new Response('<html>'))],
    ['what came back carries no list of sources', () => answering(200, { sources: 'all of them' })],
  ])('is worth asking again, since it may well answer next time: %s', async (_case, happening) => {
    happening()

    await expect(getSourcesInNotebookFromBrowser('aqueducts')).resolves.toEqual({
      answered: false,
      worthAskingAgain: true,
    })
  })
})

describe('a question about a notebook’s sources that was refused', () => {
  it.each([
    ['the reader is no longer signed in', 401, { message: 'Sign in first.' }],
    ['the notebook is not theirs, or is gone', 404, { message: 'No such notebook.' }],
  ])('is not worth asking again, since nothing about it will change: %s', async (
    _case,
    status,
    body,
  ) => {
    answering(status, body)

    await expect(getSourcesInNotebookFromBrowser('aqueducts')).resolves.toEqual({
      answered: false,
      worthAskingAgain: false,
    })
  })
})
