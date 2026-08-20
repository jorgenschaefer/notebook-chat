/**
 * @file What the seed script does to the account table, kept apart from the reads the
 * application makes. Nothing the internet can reach may import this module: accounts exist only
 * because the deployer seeded them, and an application holding no way to create one is a
 * stronger statement of that than a route that merely declines to.
 */
import { prisma } from '@/lib/db/prismaClient'

export async function getUserEmailsOtherThan(emails: string[]): Promise<string[]> {
  const others = await prisma.user.findMany({
    where: { email: { notIn: emails } },
    select: { email: true },
  })

  return others.map((other) => other.email)
}

export async function createUser(email: string, passwordHash: string): Promise<void> {
  await prisma.user.create({ data: { email, passwordHash } })
}

export async function resetUserPasswordAndDeleteSessions(
  id: string,
  passwordHash: string,
): Promise<void> {
  await prisma.$transaction([
    prisma.user.update({ where: { id }, data: { passwordHash } }),
    prisma.session.deleteMany({ where: { userId: id } }),
  ])
}
