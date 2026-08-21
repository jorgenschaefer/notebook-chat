import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getSourceTextFromBrowser } from './getSourceTextFromBrowser'

const fetching = vi.fn()

const storedText = {
  id: 'the-cited-source',
  textBody: 'The arches of the Aqua Claudia were laid in courses of tufa.',
}

const answering = (body: unknown, status = 200) =>
  fetching.mockResolvedValue(new Response(JSON.stringify(body), { status }))

beforeEach(() => {
  fetching.mockReset()
  answering({ source: storedText })
  vi.stubGlobal('fetch', fetching)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('asking for the text a source stored', () => {
  it('asks the route that serves it, naming the source in the path', async () => {
    await getSourceTextFromBrowser('a source/of mine')

    expect(fetching.mock.calls[0][0]).toBe('/api/sources/a%20source%2Fof%20mine/text')
  })

  it('is answered with the text, which the cited passage is then read against', async () => {
    await expect(getSourceTextFromBrowser('the-cited-source')).resolves.toEqual(storedText)
  })
})

describe('asking for text that does not come back', () => {
  it('is nothing at all when the source is not there to be read', async () => {
    answering({ message: 'No such source.' }, 404)

    await expect(getSourceTextFromBrowser('the-cited-source')).resolves.toBeNull()
  })

  it('is nothing at all when the asking itself came to nothing', async () => {
    fetching.mockRejectedValue(new Error('the browser is offline'))

    await expect(getSourceTextFromBrowser('the-cited-source')).resolves.toBeNull()
  })

  it('is nothing at all when what came back is shaped like something else', async () => {
    answering({ source: 'a string where a source should be' })

    await expect(getSourceTextFromBrowser('the-cited-source')).resolves.toBeNull()
  })

  it('is nothing at all when what came back names no source, however much text it carries', async () => {
    answering({ source: { textBody: 'text belonging to nothing in particular' } })

    await expect(getSourceTextFromBrowser('the-cited-source')).resolves.toBeNull()
  })
})
