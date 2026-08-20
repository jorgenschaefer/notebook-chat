import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/db/prismaClient'

const migrationsOnDisk = readdirSync('prisma/migrations', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

describe('the database this run was pointed at', () => {
  it('is reachable over the connection string the application uses', async () => {
    const rows = await prisma.$queryRaw<{ reachable: number }[]>`select 1 as reachable`

    expect(rows).toEqual([{ reachable: 1 }])
  })

  it('has migrations to compare against, without which the next assertion holds vacuously', () => {
    expect(migrationsOnDisk.length).toBeGreaterThan(0)
  })

  it('has every migration in the repository applied to it', async () => {
    const applied = await prisma.$queryRaw<{ migration_name: string }[]>`
      select migration_name from _prisma_migrations
      where finished_at is not null and rolled_back_at is null
    `

    expect(applied.map((row) => row.migration_name).sort()).toEqual(migrationsOnDisk)
  })
})
