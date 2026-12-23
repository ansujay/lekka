import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // iPhone viewport on Chromium: runs anywhere, including this Linux host.
    { name: 'chromium-mobile', use: { ...devices['Pixel 7'], viewport: { width: 393, height: 852 } } },
    // Real WebKit iPhone. Needs webkit system libraries (see README); CI runs chromium only.
    { name: 'Mobile Safari', use: { ...devices['iPhone 15'] } },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --host localhost`,
    url: `http://localhost:${PORT}/lekka/`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
