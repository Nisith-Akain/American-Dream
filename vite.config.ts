import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any GitHub Pages sub-path.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
    // Some tests play many days. They still have to pass while the computer is busy.
    testTimeout: 30_000,
  },
});
