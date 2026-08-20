import { hashPassword, verifyPassword } from '@/lib/auth/passwordHash'
import type { SeedCredential } from '@/lib/users/seedCredentials'
import {
  createUser,
  getUserEmailsOtherThan,
  resetUserPasswordAndDeleteSessions,
} from '@/lib/users/seedUserStore'
import { getUserByEmail } from '@/lib/users/userStore'

export type SeedOutcome = 'created' | 'password reset' | 'unchanged'

export interface UserSeedOutcome {
  email: string
  outcome: SeedOutcome
}

export interface SeedReport {
  seeded: UserSeedOutcome[]
  /**
   * Accounts held by the database that no seed variable names, left exactly as they were. An
   * account is only ever created by seeding, so one of these is the remains of an earlier run
   * under a different email -- an account that can still be signed in to, which is worth saying
   * out loud, and which may own work that deleting it on a guess would take with it.
   */
  accountsTheEnvironmentDoesNotName: string[]
}

export async function seedUsers(credentials: SeedCredential[]): Promise<SeedReport> {
  const seeded: UserSeedOutcome[] = []

  for (const credential of credentials) {
    seeded.push({ email: credential.email, outcome: await seedUserNamingItOnFailure(credential) })
  }

  return {
    seeded,
    accountsTheEnvironmentDoesNotName: await getUserEmailsOtherThan(
      credentials.map((credential) => credential.email),
    ),
  }
}

// Seeding one account can fail on that account rather than on the run -- a stored hash that is
// not a digest, a row the database refuses -- and an operator reading one line of output needs
// to know which of the two accounts it was.
async function seedUserNamingItOnFailure(credential: SeedCredential): Promise<SeedOutcome> {
  try {
    return await seedUser(credential)
  } catch (failure) {
    const reason = failure instanceof Error ? failure.message : failure

    throw new Error(`seeding ${credential.email} failed: ${reason}`)
  }
}

async function seedUser({ email, password }: SeedCredential): Promise<SeedOutcome> {
  const existing = await getUserByEmail(email)

  if (!existing) {
    await createUser(email, await hashPassword(password))
    return 'created'
  }

  // Whether the password changed is decided by verifying it against the stored hash, not by
  // hashing it again and comparing: argon2id salts every hash, so two hashes of one password
  // differ, and comparing them would report a change on every run and sign both accounts out.
  if (await verifyPassword(existing.passwordHash, password)) {
    return 'unchanged'
  }

  await resetUserPasswordAndDeleteSessions(existing.id, await hashPassword(password))
  return 'password reset'
}
