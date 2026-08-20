import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

// Two versions here are held back on purpose, and both are lint-toolchain constraints.
// TypeScript stays on 6.x because typescript-eslint refuses to load against the 7.0 native
// compiler, and ESLint stays on 9.x because the eslint-plugin-react bundled inside
// eslint-config-next crashes on ESLint 10's rule context. Move either forward only together
// with the config that consumes it.
const config = [
  { ignores: ['.next/**', '.vercel/**', 'lib/generated/**'] },
  ...nextCoreWebVitals,
  ...nextTypescript,
]

export default config
