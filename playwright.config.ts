import { defineConfig, devices } from '@playwright/test'

const liveURL = process.env.BRIGHTSIDE_BASE_URL
const previewURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './tests',
  outputDir: liveURL ? '.artifacts/playwright-live' : '.artifacts/playwright',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || undefined,
    baseURL: liveURL ?? previewURL,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: liveURL ? undefined : {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: previewURL,
  },
})
