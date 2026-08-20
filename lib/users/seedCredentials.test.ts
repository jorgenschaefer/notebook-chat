import { describe, expect, it } from 'vitest'
import { readSeedCredentials } from '@/lib/users/seedCredentials'

const environment = {
  SEED_USER_A_EMAIL: 'first@example.com',
  SEED_USER_A_PASSWORD: 'first password',
  SEED_USER_B_EMAIL: 'second@example.com',
  SEED_USER_B_PASSWORD: 'second password',
}

describe('the seed credentials in the environment', () => {
  it('are the two accounts the seed will create', () => {
    expect(readSeedCredentials(environment)).toEqual([
      { email: 'first@example.com', password: 'first password' },
      { email: 'second@example.com', password: 'second password' },
    ])
  })

  it('are refused, naming the variable, when a password is absent', () => {
    const withoutPassword = { ...environment, SEED_USER_A_PASSWORD: undefined }

    expect(() => readSeedCredentials(withoutPassword)).toThrow(/SEED_USER_A_PASSWORD is not set/)
  })

  it('carry a password exactly as it was set, whitespace and all', () => {
    const paddedPassword = ' a padded password '

    expect(readSeedCredentials({ ...environment, SEED_USER_A_PASSWORD: paddedPassword })[0].password)
      .toBe(paddedPassword)
  })

  it('are refused, naming the variable, when an email is absent', () => {
    const withoutEmail = { ...environment, SEED_USER_B_EMAIL: undefined }

    expect(() => readSeedCredentials(withoutEmail)).toThrow(/SEED_USER_B_EMAIL is not set/)
  })

  it('accept a password of exactly twelve characters', () => {
    const twelveCharacters = 'twelvechars!'

    expect(readSeedCredentials({ ...environment, SEED_USER_A_PASSWORD: twelveCharacters })).toEqual([
      { email: 'first@example.com', password: twelveCharacters },
      { email: 'second@example.com', password: 'second password' },
    ])
  })

  it('are refused when a password is shorter than twelve characters', () => {
    expect(() =>
      readSeedCredentials({ ...environment, SEED_USER_B_PASSWORD: 'elevenchars' }),
    ).toThrow(/SEED_USER_B_PASSWORD/)
  })

  it('are refused when both accounts name the same email, which would seed only one', () => {
    const oneEmailTwice = { ...environment, SEED_USER_B_EMAIL: environment.SEED_USER_A_EMAIL }

    expect(() => readSeedCredentials(oneEmailTwice)).toThrow(/same email/)
  })

  it('are refused when an email is nothing but whitespace', () => {
    const blankEmail = { ...environment, SEED_USER_A_EMAIL: '   ' }

    expect(() => readSeedCredentials(blankEmail)).toThrow(/SEED_USER_A_EMAIL is not set/)
  })

  it('carry an email with its surrounding whitespace removed', () => {
    const paddedEmail = { ...environment, SEED_USER_A_EMAIL: '  first@example.com\n' }

    expect(readSeedCredentials(paddedEmail)[0].email).toBe('first@example.com')
  })
})
