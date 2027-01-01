import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'dist-desktop',
      'release',
      'node_modules',
      'test-results',
      'playwright-report',
      'coverage',
      'docs/play',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // The simulation is the whole game with no browser and no hidden inputs.
    files: ['src/sim/**/*.ts'],
    ignores: ['src/sim/**/*.test.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'localStorage',
        'navigator',
        'fetch',
        'performance',
        'setTimeout',
        'setInterval',
        'crypto',
        'Date',
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use ctx.rng so runs stay reproducible.' },
      ],
      'no-restricted-imports': ['error', { patterns: ['phaser', '**/game/**', '**/ui/**'] }],
    },
  },
);
