import { defineConfig } from 'vitest/config'

const excludedFromEveryLayer = ['**/node_modules/**', '.next/**', '.vercel/**']

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    // Off because a module may make the call a test asks about while it is imported, which is
    // before the first test runs and so would be cleared away.
    clearMocks: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: ['**/*.test.ts', '**/*.test.tsx'],
          exclude: [...excludedFromEveryLayer, 'tests/integration/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'node',
          // One database stands behind every file here, and several of them count rows and seed
          // accounts, so two files running at once would read each other's work as their own.
          fileParallelism: false,
          include: ['tests/integration/**/*.test.ts'],
          exclude: excludedFromEveryLayer,
        },
      },
    ],
  },
})
