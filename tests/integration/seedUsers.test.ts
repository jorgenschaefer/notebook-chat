import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { verifyPassword } from '@/lib/auth/passwordHash'
import { getUserIdForSessionToken, issueSession } from '@/lib/auth/session'
import { prisma } from '@/lib/db/prismaClient'
import { runSeed } from './seedScript'

const renamedEmailA = 'seed-a-renamed@example.invalid'
const emailA = 'seed-a@example.invalid'
const emailB = 'seed-b@example.invalid'
const passwordA = 'first seeded password'
const passwordB = 'second seeded password'

const seedEnvironment = {
  SEED_USER_A_EMAIL: emailA,
  SEED_USER_A_PASSWORD: passwordA,
  SEED_USER_B_EMAIL: emailB,
  SEED_USER_B_PASSWORD: passwordB,
}

async function seededUser(email: string) {
  const account = await prisma.user.findUnique({ where: { email } })

  if (!account) throw new Error(`the seed left no account for ${email}`)

  return account
}

/** The token of a session opened for that account, as signing in would leave behind. */
async function openSession(email: string): Promise<string> {
  return issueSession((await seededUser(email)).id)
}

async function deleteSeededUsers(): Promise<void> {
  await prisma.user.deleteMany({ where: { email: { in: [emailA, emailB, renamedEmailA] } } })
}

describe('the seed script', () => {
  beforeEach(deleteSeededUsers)
  afterEach(deleteSeededUsers)

  it('creates exactly the two accounts the environment names', async () => {
    const accountsBefore = await prisma.user.count()

    const run = await runSeed(seedEnvironment)

    expect(run.exitCode, run.output).toBe(0)
    expect(await prisma.user.count()).toBe(accountsBefore + 2)
    const seeded = await prisma.user.findMany({
      where: { email: { in: [emailA, emailB] } },
      orderBy: { email: 'asc' },
    })
    expect(seeded.map((account) => account.email)).toEqual([emailA, emailB])
    expect(run.output).toContain(`${emailA}: created`)
    expect(run.output).toContain(`${emailB}: created`)
    // The accounts it just seeded are named by this environment, so the warning is not about them.
    expect(run.errorOutput).not.toMatch(new RegExp(`does not name: .*${emailA}`))
  })

  it('stores each password as an argon2id hash and in no other form', async () => {
    await runSeed(seedEnvironment)

    for (const [email, password] of [
      [emailA, passwordA],
      [emailB, passwordB],
    ]) {
      const [stored] = await prisma.$queryRaw<Record<string, unknown>[]>`
        select * from "User" where email = ${email}
      `

      expect(stored.passwordHash).toMatch(/^\$argon2id\$/)
      expect(await verifyPassword(String(stored.passwordHash), password)).toBe(true)
      expect(Object.values(stored).map(String)).not.toContain(password)
    }
  })

  it('resets a changed password and deletes the sessions of that account alone', async () => {
    await runSeed(seedEnvironment)
    const tokenA = await openSession(emailA)
    const tokenB = await openSession(emailB)
    const accountsBefore = await prisma.user.count()

    const run = await runSeed({ ...seedEnvironment, SEED_USER_A_PASSWORD: 'a replacement password' })

    expect(run.exitCode, run.output).toBe(0)
    expect(await verifyPassword((await seededUser(emailA)).passwordHash, 'a replacement password'))
      .toBe(true)
    expect(await getUserIdForSessionToken(tokenA)).toBeNull()
    expect(await getUserIdForSessionToken(tokenB)).not.toBeNull()
    expect(await prisma.user.count()).toBe(accountsBefore)
    expect(run.output).toContain(`${emailA}: password reset`)
    expect(run.output).toContain(`${emailB}: unchanged`)
  })

  it('run again with the same passwords leaves the same two accounts signed in', async () => {
    await runSeed(seedEnvironment)
    const tokenA = await openSession(emailA)
    const accountsBefore = await prisma.user.count()

    const run = await runSeed(seedEnvironment)

    expect(run.exitCode, run.output).toBe(0)
    expect(await prisma.user.count()).toBe(accountsBefore)
    expect(await verifyPassword((await seededUser(emailA)).passwordHash, passwordA)).toBe(true)
    expect(await verifyPassword((await seededUser(emailB)).passwordHash, passwordB)).toBe(true)
    expect(await getUserIdForSessionToken(tokenA)).not.toBeNull()
    expect(run.output).toContain(`${emailA}: unchanged`)
    expect(run.output).toContain(`${emailB}: unchanged`)
  })

  it('refuses a password shorter than twelve characters and creates nothing', async () => {
    const accountsBefore = await prisma.user.count()

    const run = await runSeed({ ...seedEnvironment, SEED_USER_B_PASSWORD: 'elevenchars' })

    expect(run.exitCode, run.output).toBe(1)
    expect(run.output).toContain('SEED_USER_B_PASSWORD')
    // The variable is named, the value it held is not: this message reaches a deploy log.
    expect(run.output).not.toContain('elevenchars')
    expect(await prisma.user.count()).toBe(accountsBefore)
    // Not even the first account, whose own credentials were faultless: the refusal comes
    // before the first write, not part-way through.
    expect(await prisma.user.findUnique({ where: { email: emailA } })).toBeNull()
  })

  it('refuses an absent password and creates nothing', async () => {
    const accountsBefore = await prisma.user.count()

    const run = await runSeed({ ...seedEnvironment, SEED_USER_B_PASSWORD: undefined })

    expect(run.exitCode, run.output).toBe(1)
    expect(run.output).toContain('SEED_USER_B_PASSWORD')
    expect(await prisma.user.count()).toBe(accountsBefore)
    expect(await prisma.user.findUnique({ where: { email: emailA } })).toBeNull()
  })

  it('names the account left behind when the environment stops naming it', async () => {
    await runSeed(seedEnvironment)

    const run = await runSeed({ ...seedEnvironment, SEED_USER_A_EMAIL: renamedEmailA })

    expect(run.exitCode, run.output).toBe(0)
    expect(run.errorOutput).toMatch(new RegExp(`does not name: .*${emailA}`))
    // Named, not deleted: the account may own a reviewer's work, and a mistyped email is a
    // reason to tell the operator, not a reason to destroy data on their behalf.
    expect(await prisma.user.findUnique({ where: { email: emailA } })).not.toBeNull()
  })

  it('names the account it was working on when seeding it fails', async () => {
    await prisma.user.create({ data: { email: emailA, passwordHash: 'not a digest at all' } })

    const run = await runSeed(seedEnvironment)

    expect(run.exitCode, run.output).toBe(1)
    expect(run.output).toContain(emailA)
  })
})
