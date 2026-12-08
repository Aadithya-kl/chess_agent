import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// The coach evaluation (eval/coach): run on demand, never part of `pnpm test`. It talks to Stockfish and to the model.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('../../', import.meta.url)) } },
  test: {
    root: fileURLToPath(new URL('../../', import.meta.url)),
    environment: 'node',
    include: ['eval/coach/*.eval.ts'],
    testTimeout: 60 * 60_000,
    hookTimeout: 60_000,
    // The route reads NODE_ENV for its timings; "test" would shrink them to unit-test values.
    env: { NODE_ENV: 'production' },
  },
})
