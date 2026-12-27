import { defineConfig } from '@playwright/test';

// scripts/accessibility-preview.ts, which starts the server, reads the same setting. Another port lets
// two copies of the repository run their tests at once.
const port = process.env.E2E_PORT || '4322';
const baseURL = `http://127.0.0.1:${port}/astro-baby-item-recalls/`;

export default defineConfig({
  testDir: './e2e',
  // The tests only read a static site, so they can share the one server.
  fullyParallel: true,
  workers: 4,
  // A test.only left in by mistake would skip every other test and still let the deploy through.
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    // To step through a failure afterwards: npx playwright show-trace <file>.
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    // Safari's engine, for the tests of the site's own scripts with this tag in their title. All of
    // them would take too long, and some count requests the way Chromium does.
    { name: 'webkit', use: { browserName: 'webkit' }, grep: /@webkit/ },
  ],
  webServer: {
    command: 'npx tsx scripts/accessibility-preview.ts',
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
