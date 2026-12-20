import { defineConfig, devices } from '@playwright/test';
import { PORTAL_URL } from './support/portal-server';

/** Browser tests: the built portal against the built API, judged by what is on screen. */
export default defineConfig({
  testDir: './specs',
  globalSetup: './support/global-setup.ts',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  outputDir: '../../dist/e2e-portal',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: PORTAL_URL,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
});
