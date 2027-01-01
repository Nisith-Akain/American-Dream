import { defineConfig } from '@playwright/test';

/** Two copies of the desktop app on this computer. `node tools/desktop.ts test` builds it first. */
export default defineConfig({
  testDir: 'tests/desktop',
  timeout: 90_000,
  fullyParallel: true,
  // Two tests are four windows: enough for a computer its owner is also using.
  workers: 2,
  reporter: [['list']],
});
