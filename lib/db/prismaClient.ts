import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/lib/generated/prisma/client'

function connectPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL

  if (!connectionString) {
    throw new Error('DATABASE_URL is not set; the application cannot reach its database.')
  }

  // The pooled connection string, always: a function opens a connection per invocation, and a
  // direct Postgres connection limit is exhausted long before the traffic looks heavy.
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
}

// Every edit in development re-evaluates this module, and each new client brings its own pool, so
// the client outlives the module rather than the other way round.
const clientHolder = globalThis as { prismaClient?: PrismaClient }

export const prisma = (clientHolder.prismaClient ??= connectPrismaClient())
