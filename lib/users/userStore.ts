import { prisma } from '@/lib/db/prismaClient'

export interface User {
  id: string
  email: string
  passwordHash: string
}

/**
 * The account holding exactly this address, matched as stored.
 *
 * Not case-insensitively, tempting as that is for someone typing a seeded address by hand: an
 * address stored in one case and matched in another has to be normalised where it is written,
 * not where it is read, and the account table is the seed script's to normalise. Matching
 * loosely at the read instead means comparing with a pattern, and an address submitted by a
 * stranger is not a pattern to match accounts against.
 */
export async function getUserByEmail(email: string): Promise<User | null> {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, passwordHash: true },
  })
}
