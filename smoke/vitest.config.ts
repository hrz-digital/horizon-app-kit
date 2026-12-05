import { defineConfig } from 'vitest/config'

// Apart from `npm run check`, whose test run does not include these files.
export default defineConfig({ test: { include: ['smoke/**/*.smoke.ts'], testTimeout: 120_000 } })
