import { prisma } from '@/lib/db/prismaClient'

export interface Session {
  userId: string
  expiresAt: Date
}

export interface IssuedSession extends Session {
  tokenHash: string
}

export async function createSession(session: IssuedSession): Promise<void> {
  await prisma.session.create({ data: session })
}

export async function getSessionByTokenHash(tokenHash: string): Promise<Session | null> {
  return prisma.session.findUnique({
    where: { tokenHash },
    select: { userId: true, expiresAt: true },
  })
}

// Deleting by a hash no row carries is not an error: signing out twice, or with a token that was
// already revoked, leaves the caller in the state it asked for either way.
export async function deleteSessionByTokenHash(tokenHash: string): Promise<void> {
  await prisma.session.deleteMany({ where: { tokenHash } })
}
