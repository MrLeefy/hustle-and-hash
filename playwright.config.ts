import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Defensive fallback so subshells without PLAYWRIGHT_BROWSERS_PATH still bind
// to preinstalled /opt/ms-playwright/chromium-1255 with zero downloads.
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('/opt/ms-playwright')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/ms-playwright';
}

const PREVIEW_URL = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // Cap local workers at 2 on 4-vCPU devbox so software-rendered 60fps Canvas 2D RAF loops stay smooth.
  workers: process.env.CI ? 1 : 2,
  timeout: 30_000,
  expect: {
    timeout: 5_000,
  },
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
  ],
  use: {
    baseURL: PREVIEW_URL,
    headless: true,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
      },
    },
    {
      name: 'mobile-landscape',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 844, height: 390 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: PREVIEW_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
