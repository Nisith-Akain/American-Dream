/**
 * The desktop app. `run` starts it, `test` plays it with two players, `exe` makes the files people
 * can download, in release/, and `linux` the same for Linux. Nothing is uploaded anywhere.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { build } from 'vite';

const task = process.argv[2] ?? 'run';

/** Without `npx`, which does not work from a folder with an & in its name. */
function node(...args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit' });
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${args[0]} stopped with ${code}`)),
    );
  });
}

/** The same picture as the icon in the browser tab: eight by eight, made large. */
function icon(size: number): Buffer {
  const rows = ['........', '........', '........', '.######.', '........', '.######.', '.#....#.'];
  const cell = size / 8;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const on = rows[Math.floor(y / cell)]?.[Math.floor(x / cell)] === '#';
      raw.set(on ? [0xf7, 0xe0, 0x8a] : [0x14, 0x12, 0x1f], y * (size * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const ends = Buffer.alloc(8);
    ends.writeUInt32BE(data.length, 0);
    ends.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ...[chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))],
  ]);
}

await build({ logLevel: 'warn' });
for (const [i, name] of ['main', 'preload'].entries()) {
  await build({
    configFile: false,
    logLevel: 'warn',
    // Everything but Electron itself goes into the file, so the app needs no node_modules.
    ssr: { noExternal: true, external: ['electron'] },
    build: {
      ...{ ssr: `desktop/${name}.ts`, outDir: 'dist-desktop', emptyOutDir: i === 0 },
      ...{ target: 'node22', minify: false },
      rollupOptions: {
        external: ['electron', /^node:/],
        output: { format: 'cjs', entryFileNames: `${name}.cjs` },
      },
    },
  });
}
writeFileSync('dist-desktop/icon.png', icon(512));

if (task === 'run') await node('node_modules/electron/cli.js', '.');
if (task === 'test')
  await node(
    'node_modules/@playwright/test/cli.js',
    'test',
    '--config=playwright.desktop.config.ts',
  );
if (task === 'exe' || task === 'linux')
  await node(
    'node_modules/electron-builder/cli.js',
    ...[
      task === 'exe' ? '--win' : '--linux',
      '--x64',
      '--publish',
      'never',
      '--config',
      'desktop/builder.json',
      // Such as another folder, while a game from the usual one is being played.
      ...process.argv.slice(3),
    ],
  );
