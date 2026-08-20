import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getUserIdForSessionToken, issueSession, revokeSession } from '@/lib/auth/session'
import {
  createSession,
  deleteSessionByTokenHash,
  getSessionByTokenHash,
} from '@/lib/auth/sessionStore'
import { createSessionToken, hashSessionToken } from '@/lib/auth/sessionToken'

vi.mock('@/lib/auth/sessionStore', () => ({
  createSession: vi.fn(),
  getSessionByTokenHash: vi.fn(),
  deleteSessionByTokenHash: vi.fn(),
}))

const createSessionStub = vi.mocked(createSession)
const getSessionByTokenHashStub = vi.mocked(getSessionByTokenHash)
const deleteSessionByTokenHashStub = vi.mocked(deleteSessionByTokenHash)

const issuedAt = new Date('2026-03-01T12:00:00.000Z')
const sevenDaysLater = new Date('2026-03-08T12:00:00.000Z')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(issuedAt)
  createSessionStub.mockReset()
  getSessionByTokenHashStub.mockReset()
  getSessionByTokenHashStub.mockResolvedValue(null)
  deleteSessionByTokenHashStub.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('issuing a session', () => {
  it('hands the caller a token the database holds only as a hash', async () => {
    const token = await issueSession('user-1')

    expect(createSessionStub).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', tokenHash: hashSessionToken(token) }),
    )
    expect(JSON.stringify(createSessionStub.mock.calls)).not.toContain(token)
  })

  it('expires it seven days after it was issued', async () => {
    await issueSession('user-1')

    expect(createSessionStub).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: sevenDaysLater }),
    )
  })
})

describe('a session token presented to the application', () => {
  it('names the user whose unexpired session it hashes to', async () => {
    const { token, tokenHash } = createSessionToken()
    getSessionByTokenHashStub.mockResolvedValue({ userId: 'user-1', expiresAt: sevenDaysLater })

    await expect(getUserIdForSessionToken(token)).resolves.toBe('user-1')
    expect(getSessionByTokenHashStub).toHaveBeenCalledWith(tokenHash)
  })

  it('names nobody when no session hashes to it', async () => {
    await expect(getUserIdForSessionToken(createSessionToken().token)).resolves.toBeNull()
  })

  it('names nobody once the seven days have passed, and using it before then does not extend them', async () => {
    const { token } = createSessionToken()
    getSessionByTokenHashStub.mockResolvedValue({ userId: 'user-1', expiresAt: sevenDaysLater })

    await expect(getUserIdForSessionToken(token)).resolves.toBe('user-1')
    // Any renewal would have to reach the database, and nothing here wrote to it.
    expect(createSessionStub).not.toHaveBeenCalled()

    vi.setSystemTime(sevenDaysLater)

    await expect(getUserIdForSessionToken(token)).resolves.toBeNull()
  })
})

describe('revoking a session', () => {
  it('deletes it by the hash the database holds, never by the token itself', async () => {
    const { token, tokenHash } = createSessionToken()

    await revokeSession(token)

    expect(deleteSessionByTokenHashStub).toHaveBeenCalledWith(tokenHash)
  })
})
