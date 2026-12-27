import { defineConfig } from '@playwright/test';

// The port is also hard-coded in scripts/accessibility-preview.ts, which starts the server.
const baseURL = 'http://127.0.0.1:4322/astro-baby-item-recalls/';

export default defineConfig({
  testDir: './e2e',
  // The tests only read a static site, so they can share the one server.
  fullyParallel: true,
  workers: 4,
  // A test.only left in by mistake would skip every other test and still let the deploy through.
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    browserName: 'chromium',
    // To step through a failure afterwards: npx playwright show-trace <file>.
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx tsx scripts/accessibility-preview.ts',
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
