import { defineConfig, devices } from '@playwright/test';

// `release` specs test what ships and start their own servers. All other specs,
// also those of later packages, run on the `e2e` build. Both need building first.
const app = 'http://127.0.0.1:4174';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { trace: 'retain-on-failure' },
  webServer: {
    command: 'node tools/build/serve.mjs dist-e2e 4174',
    url: app,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'release-chromium', testDir: 'tests/e2e/release', use: { ...devices['Desktop Chrome'] } },
    { name: 'app-chromium', testIgnore: 'release/**', use: { ...devices['Desktop Chrome'], baseURL: app } },
    { name: 'app-webkit', testIgnore: 'release/**', use: { ...devices['Desktop Safari'], baseURL: app } },
  ],
});
