/** Runs every fast check at once and fails if any of them does. */
import { spawn } from 'node:child_process';

// Started directly: `npx` does not work from a folder with an & in its name.
const tasks: Record<string, string> = {
  types: 'node node_modules/typescript/bin/tsc --noEmit',
  eslint: 'node node_modules/eslint/bin/eslint.js .',
  prettier: 'node node_modules/prettier/bin/prettier.cjs --check .',
  data: 'node tools/checkData.ts',
  tests: 'node node_modules/vitest/vitest.mjs run',
};
const results = await Promise.all(
  Object.entries(tasks).map(
    ([name, command]) =>
      new Promise<boolean>((resolve) => {
        let output = '';
        const child = spawn(command, { shell: true });
        child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
        child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
        child.on('close', (code) => {
          console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name}`);
          if (code !== 0) console.log(output.trim().slice(-4000));
          resolve(code === 0);
        });
      }),
  ),
);
process.exitCode = results.every(Boolean) ? 0 : 1;
