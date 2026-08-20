import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Prisma Migrate is the only thing this URL serves, and it cannot run over a transaction
    // pooler; the application connects over the pooled string instead. Nothing loads a .env file
    // here, so a command run without an explicit environment fails rather than choosing a
    // database for you. Pass one on the command line: `DIRECT_DATABASE_URL=... npm run migrate`.
    url: process.env.DIRECT_DATABASE_URL,
  },
})
