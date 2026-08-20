import { prisma } from '@/lib/db/prismaClient'
import { readSeedCredentials } from '@/lib/users/seedCredentials'
import { seedUsers } from '@/lib/users/seedUsers'

try {
  const report = await seedUsers(readSeedCredentials(process.env))

  for (const { email, outcome } of report.seeded) {
    console.log(`${email}: ${outcome}`)
  }

  if (report.accountsTheEnvironmentDoesNotName.length > 0) {
    console.warn(
      `left untouched, accounts this environment does not name: ${report.accountsTheEnvironmentDoesNotName.join(', ')}`,
    )
  }
} catch (failure) {
  console.error(failure instanceof Error ? failure.message : failure)
  process.exitCode = 1
} finally {
  // The connection pool outlives the last query, so without this the script hangs after it has
  // finished rather than returning the exit code the operator is waiting on.
  await prisma.$disconnect()
}
