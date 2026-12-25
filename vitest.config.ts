import path from 'node:path'
import { defineConfig } from 'vitest/config'

// Tests of the logic (src/model, worker), without a browser. On its own because the app's
// configuration would start the worker as well. Tests in the browser: playwright.config.ts
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  test: {
    include: ['tests/model/**/*.test.ts', 'src/**/*.test.ts', 'worker/**/*.test.ts'],
    env: { TZ: 'Europe/Berlin' },
  },
})
