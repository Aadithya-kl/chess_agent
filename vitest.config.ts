import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Mirrors the "@/*" path alias from tsconfig.json so tests can import app modules.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./', import.meta.url)) } },
  test: { environment: 'node', include: ['**/*.test.ts'], exclude: ['node_modules/**', '.next/**'] },
})
