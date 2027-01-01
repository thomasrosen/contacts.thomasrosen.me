import { SAYS } from './src/version'
import { defineConfig, devices } from '@playwright/test'
import { CARDDAV_PASSWORD, PORT, SETUP, URL } from './tests/app/server'

/**
 * Tests of the finished app in a real browser, together with the real server code (`npm run test:app`).
 * The server runs on this machine only, with an address book of its own that starts empty every time.
 */
const vars = [`ACCESS_KEY:${SETUP}`, `CARDDAV_PASSWORD:${CARDDAV_PASSWORD}`].map((v) => `--var ${v}`).join(' ')
const STATE = 'node_modules/.cache/test-server'

export default defineConfig({
  testDir: 'tests/app',
  globalSetup: './tests/app/setup.ts',
  tsconfig: './tsconfig.test.json',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // generous: the address book all tests share gets large, and a map is drawn without a graphics card. Whoever waits for something that never comes still fails
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // no second try: a test that only sometimes works shall be noticed
  retries: 0,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: URL,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    screenshot: 'only-on-failure',
    trace: process.env.CI ? 'retain-on-failure' : 'off',
  },
  projects: [
    // these ask the server themselves, so they say the version as every app does
    { name: 'server', testMatch: /(server|mcp)\.spec\.ts/, use: { extraHTTPHeaders: SAYS } },
    { name: 'computer', testIgnore: /(server|mcp)\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    // the size and touch of an iPhone, in Chromium
    { name: 'phone', testIgnore: /(server|mcp)\.spec\.ts/, use: { ...devices['iPhone 15'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: `rm -rf ${STATE} && npx vite build && npx wrangler dev --local -c dist/contacts/wrangler.json --port ${PORT} --persist-to ${STATE} --show-interactive-dev-session=false ${vars}`,
    url: URL,
    timeout: 180_000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
})
