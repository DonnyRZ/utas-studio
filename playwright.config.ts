import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results/browser',
  timeout: 45_000,
  expect: { timeout: 12_000 },
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.UTAS_E2E_BASE_URL ?? 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
  },
});
