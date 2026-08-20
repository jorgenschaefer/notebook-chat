import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '@/lib/auth/passwordHash'

const password = 'a password nobody guesses'

describe('a hashed password', () => {
  it('is stored as an argon2id digest', async () => {
    expect(await hashPassword(password)).toMatch(/^\$argon2id\$/)
  })

  it('is salted per password, so hashing one password twice yields two digests', async () => {
    expect(await hashPassword(password)).not.toEqual(await hashPassword(password))
  })

  it('verifies against the password it was made from', async () => {
    expect(await verifyPassword(await hashPassword(password), password)).toBe(true)
  })

  it('does not verify against any other password', async () => {
    expect(await verifyPassword(await hashPassword(password), 'a password somebody guesses')).toBe(
      false,
    )
  })
})
