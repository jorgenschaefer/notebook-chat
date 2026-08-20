import { defineConfig } from 'vitest/config'

const excludedFromEveryLayer = ['**/node_modules/**', '.next/**', '.vercel/**']

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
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
          include: ['tests/integration/**/*.test.ts'],
          exclude: excludedFromEveryLayer,
        },
      },
    ],
  },
})
