import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hashPassword, verifyPassword } from '@/lib/auth/passwordHash'
import { issueSession } from '@/lib/auth/session'
import { signIn } from '@/lib/auth/signIn'
import { countAttemptAgainstRateLimit, forgiveCountedAttempt } from '@/lib/rateLimit/rateLimit'
import { getUserByEmail } from '@/lib/users/userStore'

vi.mock('@/lib/users/userStore', () => ({ getUserByEmail: vi.fn() }))
vi.mock('@/lib/auth/session', () => ({ issueSession: vi.fn() }))
vi.mock('@/lib/rateLimit/rateLimit', () => ({
  countAttemptAgainstRateLimit: vi.fn(),
  forgiveCountedAttempt: vi.fn(),
}))
vi.mock('@/lib/auth/passwordHash', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/auth/passwordHash')>()

  return { hashPassword: vi.fn(original.hashPassword), verifyPassword: vi.fn(original.verifyPassword) }
})

const getUserByEmailStub = vi.mocked(getUserByEmail)
const issueSessionStub = vi.mocked(issueSession)
const countAttemptAgainstRateLimitStub = vi.mocked(countAttemptAgainstRateLimit)
const forgiveCountedAttemptStub = vi.mocked(forgiveCountedAttempt)

const resetsAt = new Date('2026-03-01T12:15:00.000Z')
const countedAgainst = { scope: 'a scope', subject: 'a subject', windowStart: resetsAt }
const withinLimit = { withinLimit: true, resetsAt, retryAfterSeconds: 900, countedAgainst }
const overLimit = { withinLimit: false, resetsAt, retryAfterSeconds: 900, countedAgainst }
const verifyPasswordSpy = vi.mocked(verifyPassword)
const hashPasswordSpy = vi.mocked(hashPassword)

const email = 'reviewer@example.invalid'
const password = 'the password the account has'
const clientAddress = '203.0.113.7'

async function knownAccount() {
  return { id: 'user-1', email, passwordHash: await hashPassword(password) }
}

beforeEach(async () => {
  getUserByEmailStub.mockReset()
  getUserByEmailStub.mockResolvedValue(null)
  issueSessionStub.mockReset()
  issueSessionStub.mockResolvedValue('a session token')
  countAttemptAgainstRateLimitStub.mockReset()
  countAttemptAgainstRateLimitStub.mockResolvedValue(withinLimit)
  forgiveCountedAttemptStub.mockReset()
  verifyPasswordSpy.mockClear()
  hashPasswordSpy.mockClear()
})

describe('signing in with valid credentials', () => {
  it('opens a session for that account', async () => {
    getUserByEmailStub.mockResolvedValue(await knownAccount())

    await expect(signIn({ email, password }, clientAddress)).resolves.toEqual({
      outcome: 'signedIn',
      token: 'a session token',
    })
    expect(issueSessionStub).toHaveBeenCalledWith('user-1')
  })

  it('leaves the failed-sign-in limits where it found them, having failed nothing', async () => {
    getUserByEmailStub.mockResolvedValue(await knownAccount())

    await signIn({ email, password }, clientAddress)

    // The attempt is counted before the password is checked, because a burst of attempts has to
    // be bound by the limit too; a successful one is given back once it is known to be one.
    expect(forgiveCountedAttemptStub.mock.calls).toHaveLength(
      countAttemptAgainstRateLimitStub.mock.calls.length,
    )
    // Given back exactly what was counted, rather than a counter worked out a second time.
    expect(forgiveCountedAttemptStub).toHaveBeenCalledWith(withinLimit)
  })
})

describe('a sign-in that cannot be granted', () => {
  it('is refused identically whether the email has no account or the password is wrong', async () => {
    const unknownEmail = await signIn({ email: 'nobody@example.invalid', password }, clientAddress)

    getUserByEmailStub.mockResolvedValue(await knownAccount())
    const wrongPassword = await signIn({ email, password: 'not the password' }, clientAddress)

    expect(unknownEmail).toEqual({ outcome: 'refused' })
    expect(wrongPassword).toEqual(unknownEmail)
  })

  it('verifies a password even when no account holds the email, so the two cost the same', async () => {
    await signIn({ email: 'nobody@example.invalid', password }, clientAddress)

    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1)
    // Against a decoy digest, so an absent account costs an argon2id verification all the same.
    expect(verifyPasswordSpy.mock.calls[0][0]).toMatch(/^\$argon2id\$/)
    expect(await verifyPasswordSpy.mock.results[0].value).toBe(false)
  })

  it('costs one argon2id verification and no hashing, whichever of the two it was', async () => {
    const account = await knownAccount()
    hashPasswordSpy.mockClear()

    await signIn({ email: 'nobody@example.invalid', password }, clientAddress)
    const costOfAnUnknownEmail = {
      verifications: verifyPasswordSpy.mock.calls.length,
      hashes: hashPasswordSpy.mock.calls.length,
    }

    verifyPasswordSpy.mockClear()
    hashPasswordSpy.mockClear()
    getUserByEmailStub.mockResolvedValue(account)
    await signIn({ email, password: 'not the password' }, clientAddress)

    // Equal work, so the two refusals take equally long: an unknown email that skipped the
    // verification, or a decoy digest hashed on the spot, would answer in a different time and
    // say by that alone which of the two had happened.
    expect({
      verifications: verifyPasswordSpy.mock.calls.length,
      hashes: hashPasswordSpy.mock.calls.length,
    }).toEqual(costOfAnUnknownEmail)
    expect(costOfAnUnknownEmail).toEqual({ verifications: 1, hashes: 0 })
  })

  it('has its decoy digest ready before the first request, which therefore costs no more than the next', async () => {
    vi.resetModules()
    const { hashPassword: freshHashPassword } = await import('@/lib/auth/passwordHash')
    const { signIn: freshSignIn } = await import('@/lib/auth/signIn')
    const hashesWhileLoading = vi.mocked(freshHashPassword).mock.calls.length

    await freshSignIn({ email: 'nobody@example.invalid', password }, clientAddress)

    expect(hashesWhileLoading).toBe(1)
    expect(vi.mocked(freshHashPassword).mock.calls.length).toBe(hashesWhileLoading)
  })

  it('opens no session', async () => {
    getUserByEmailStub.mockResolvedValue(await knownAccount())

    await signIn({ email, password: 'not the password' }, clientAddress)

    expect(issueSessionStub).not.toHaveBeenCalled()
  })

  it('counts against the submitted email and the client address alike, account or no account', async () => {
    await signIn({ email: 'nobody@example.invalid', password }, clientAddress)

    expect(countAttemptAgainstRateLimitStub).toHaveBeenCalledWith(
      expect.objectContaining({ attempts: 10, windowMs: 15 * 60 * 1000 }),
      'nobody@example.invalid',
    )
    expect(countAttemptAgainstRateLimitStub).toHaveBeenCalledWith(
      expect.objectContaining({ attempts: 20, windowMs: 15 * 60 * 1000 }),
      clientAddress,
    )
  })

  it('counts the email exactly as it was submitted, which is the address it was tried against', async () => {
    await signIn({ email, password }, clientAddress)

    expect(countAttemptAgainstRateLimitStub).toHaveBeenCalledWith(expect.anything(), email)
  })
})

describe('a sign-in past the failed-attempt limit', () => {
  it('is refused as rate-limited, naming when the caller may try again', async () => {
    countAttemptAgainstRateLimitStub.mockResolvedValue(overLimit)
    getUserByEmailStub.mockResolvedValue(await knownAccount())

    await expect(signIn({ email, password }, clientAddress)).resolves.toEqual({
      outcome: 'rateLimited',
      resetsAt,
      retryAfterSeconds: 900,
    })
  })

  it('does no work downstream of the limit: no lookup, no verification, no session', async () => {
    countAttemptAgainstRateLimitStub.mockResolvedValue(overLimit)

    await signIn({ email, password }, clientAddress)

    expect(getUserByEmailStub).not.toHaveBeenCalled()
    expect(verifyPasswordSpy).not.toHaveBeenCalled()
    expect(issueSessionStub).not.toHaveBeenCalled()
    expect(forgiveCountedAttemptStub).not.toHaveBeenCalled()
  })

  it('is refused the same way for an email with no account, so a refusal never says one exists', async () => {
    countAttemptAgainstRateLimitStub.mockResolvedValue(overLimit)
    const unknownEmail = await signIn({ email: 'nobody@example.invalid', password }, clientAddress)

    getUserByEmailStub.mockResolvedValue(await knownAccount())
    const knownEmail = await signIn({ email, password: 'not the password' }, clientAddress)

    expect(knownEmail).toEqual(unknownEmail)
  })

  it('counts the attempt against the address as well, even once the email itself is locked', async () => {
    countAttemptAgainstRateLimitStub.mockResolvedValueOnce(overLimit)

    await signIn({ email, password }, clientAddress)

    // Otherwise an address could go on hammering a locked email for free, and the limit meant
    // to bound that address would never see any of it.
    expect(countAttemptAgainstRateLimitStub).toHaveBeenCalledWith(
      expect.objectContaining({ attempts: 20, windowMs: 15 * 60 * 1000 }),
      clientAddress,
    )
  })
})
