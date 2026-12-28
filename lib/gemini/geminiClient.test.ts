import { GoogleGenAI } from '@google/genai'
import { afterEach, expect, it, vi } from 'vitest'
import { geminiClient } from './geminiClient'

vi.mock('@google/genai', () => ({ GoogleGenAI: vi.fn() }))

afterEach(() => {
  vi.unstubAllEnvs()
})

it('names the API version, because the default of the SDK does not serve every model', () => {
  vi.stubEnv('GEMINI_API_KEY', 'a-key')

  geminiClient()

  expect(GoogleGenAI).toHaveBeenCalledWith({ apiKey: 'a-key', apiVersion: 'v1beta' })
})
