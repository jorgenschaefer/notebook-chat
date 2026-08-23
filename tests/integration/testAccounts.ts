/**
 * @file Accounts for a test to sign in as, and the removal of them afterwards. The integration
 * suite runs every file against one database, so each file keeps to a domain of its own and
 * clears out what it created; this is the seeding and the clearing, in one place rather than
 * copied into each file that needs a user.
 */
import { hashPassword } from '@/lib/auth/passwordHash'
import { prisma } from '@/lib/db/prismaClient'
import { createUser } from '@/lib/users/seedUserStore'
import { getUserByEmail } from '@/lib/users/userStore'

/** The password every test account holds, which no test has any reason to vary. */
export const TEST_ACCOUNT_PASSWORD = 'the password the account has'

/** The address an account of this name goes by, which is half of what signing in as it takes. */
export const emailOfTestAccount = (name: string, testDomain: string) => `${name}${testDomain}`

/** An account at `<name><testDomain>`, and the id of the user it belongs to. */
export async function createTestAccount(name: string, testDomain: string): Promise<string> {
  const email = emailOfTestAccount(name, testDomain)
  await createUser(email, await hashPassword(TEST_ACCOUNT_PASSWORD))
  const account = await getUserByEmail(email)

  if (!account) throw new Error(`the account ${email} was not created`)

  return account.id
}

/**
 * Every account of one test domain, and with them - the owner relation cascades - everything
 * those accounts own.
 */
export async function removeTestAccounts(testDomain: string): Promise<void> {
  await prisma.user.deleteMany({ where: { email: { endsWith: testDomain } } })
}
