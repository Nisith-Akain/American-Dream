import { defineConfig, devices } from '@playwright/test';

/** Set E2E_PORT to run beside another copy of the tests. */
const PORT = process.env['E2E_PORT'] ?? '4173';

export default defineConfig({
  testDir: 'tests/e2e',
  // Generous, so the suite also passes on a computer that is kept half free for its owner.
  timeout: 120_000,
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } },
    },
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: {
    // Vite allows one preview per project. The tests use a port of their own, so a game that is
    // already being played is not in the way.
    // Without npm: its shortcuts do not work from a folder with an & in its name.
    command: `node node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
