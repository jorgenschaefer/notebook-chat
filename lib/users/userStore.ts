import { prisma } from '@/lib/db/prismaClient'

export interface User {
  id: string
  email: string
  passwordHash: string
}

export async function getUserByEmail(email: string): Promise<User | null> {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, passwordHash: true },
  })
}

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
