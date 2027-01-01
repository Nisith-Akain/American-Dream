/** Coming in with a web browser: the page, the line to the world, and who is turned away. */
import { request } from 'node:http';
import { connect, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { connectTo } from '../src/net/client.ts';
import { foundShape, PROTOCOL, WORLD_TAG } from '../src/net/protocol.ts';
import { newSecret, startServer, type Host } from '../src/net/server.ts';
import { frame, goodHost, readFrames } from '../src/net/web.ts';

const open: { close(): unknown }[] = [];
afterEach(async () => {
  for (const one of open.splice(0).reverse()) await one.close();
});
const hostKey = newSecret();
const evil = `Ana's <b>"world"</b>`;
async function serve(web = true): Promise<Host> {
  const host = await startServer({
    world: { id: 'abc', name: evil, cityId: 'phoenix', seed: 'secret-seed', size: 'giant' },
    ...{ rules: { together: true }, passes: [], hostKey, port: 0, searchPort: 0 },
    pages: web
      ? (path) =>
          Promise.resolve(
            path === '/index.html'
              ? { body: Buffer.from('<html><head></head></html>'), type: 'text/html' }
              : path === '/assets/a.js'
                ? { body: Buffer.from('x'.repeat(5000)), type: 'text/javascript' }
                : null,
          )
      : null,
    onPasses: () => undefined,
  });
  open.push(host);
  return host;
}
interface Answer {
  code: number;
  text: string;
  headers: Record<string, unknown>;
}
const get = (port: number, path: string, headers: Record<string, string> = {}): Promise<Answer> =>
  new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (part: string) => (text += part));
      response.on('end', () =>
        resolve({ code: response.statusCode!, text, headers: response.headers }),
      );
    })
      .on('error', reject)
      .end();
  });
/** A frame as a page sends it, masked. */
function masked(kind: number, body: string | Buffer, last = true): Buffer {
  const bytes = Buffer.from(body);
  const mask = Buffer.from([1, 2, 3, 4]);
  const head =
    bytes.length < 126
      ? Buffer.from([kind | (last ? 0x80 : 0), 0x80 | bytes.length])
      : Buffer.from([kind | (last ? 0x80 : 0), 0xfe, bytes.length >> 8, bytes.length & 255]);
  return Buffer.concat([head, mask, bytes.map((byte, i) => byte ^ mask[i % 4]!)]);
}
/** Asks to talk, and waits for the first answer. */
function knock(
  port: number,
  origin: string | null,
  host = `127.0.0.1:${port}`,
): Promise<[string, Socket]> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    open.push({ close: () => socket.destroy() });
    socket.on('error', () => undefined);
    socket.once('data', (data: Buffer) => resolve([data.toString('latin1').slice(0, 12), socket]));
    socket.write(
      `GET /world HTTP/1.1\r\nhost: ${host}\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-version: 13\r\nsec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==\r\n${origin === null ? '' : `origin: ${origin}\r\n`}\r\n`,
    );
  });
}

describe('the page', () => {
  it('is handed out with the world written in it, and never the seed', async () => {
    const { port } = await serve();
    const { code, text, headers } = await get(port, '/');
    expect(code).toBe(200);
    expect(headers['content-security-policy']).toContain("default-src 'none'");
    const content = new RegExp(`<meta name="${WORLD_TAG}" content="([^"]*)" />`).exec(text)![1]!;
    expect(content).not.toMatch(/[<>']/);
    const plain = content.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
    expect(foundShape.parse(JSON.parse(plain)).world).toMatchObject({ name: evil, size: 'giant' });
    expect(text).not.toContain('secret-seed');
  });
  it('comes smaller to browsers that can unpack it', async () => {
    const { port } = await serve();
    expect((await get(port, '/assets/a.js')).text).toHaveLength(5000);
    const packed = await get(port, '/assets/a.js', { 'accept-encoding': 'gzip' });
    expect(packed.headers['content-encoding']).toBe('gzip');
    expect(Number(packed.headers['content-length'])).toBeLessThan(200);
  });
  it('is all there is, and only under an address on this network', async () => {
    const { port } = await serve();
    expect((await get(port, '/other')).code).toBe(404);
    expect((await get(port, '/%')).code).toBe(400);
    expect((await get(port, '/', { host: 'evil.example' })).code).toBe(403);
    for (const host of ['192.168.1.4:47625', '127.0.0.1', 'localhost:1', '[::1]:80'])
      expect(goodHost(host), host).toBe(true);
    for (const host of ['', undefined, '8.8.8.8', 'a.b', '192.168.1.4.evil.com', '192.168.1.4@x'])
      expect(goodHost(host), host).toBe(false);
  });
  it('stays closed when the host did not want it', async () => {
    const { port } = await serve(false);
    await expect(get(port, '/')).rejects.toThrow();
  });
});

describe('the line to the world', () => {
  it('is only for the page that came from here', async () => {
    const { port } = await serve();
    expect((await knock(port, `http://127.0.0.1:${port}`))[0]).toBe('HTTP/1.1 101');
    expect((await knock(port, 'http://evil.example'))[0]).toBe('HTTP/1.1 403');
    expect((await knock(port, null))[0]).toBe('HTTP/1.1 403');
    expect((await knock(port, 'http://evil.example', 'evil.example'))[0]).toBe('HTTP/1.1 403');
  });
  it('asks the host first, like any other', async () => {
    const { port } = await serve();
    const heard: string[] = [];
    const ana = connectTo(
      { address: '127.0.0.1', port },
      { name: 'Ana', look: 0, pass: null, host: hostKey },
      (message) => heard.push(message.t),
      () => undefined,
    );
    open.push(ana);
    await expect.poll(() => heard).toContain('welcome');
    const [, socket] = await knock(port, `http://127.0.0.1:${port}`);
    let answer = '';
    socket.on('data', (data: Buffer) => (answer += data.toString('latin1')));
    const join = { t: 'join', v: PROTOCOL, name: 'Web', look: 1, pass: null, host: null };
    socket.write(masked(1, JSON.stringify(join)));
    await expect.poll(() => answer).toContain('"asking"');
    await expect.poll(() => heard).toContain('ask');
    expect(answer).not.toContain('secret-seed');
  });
  it('hangs up on nonsense', async () => {
    const { port } = await serve();
    const [, socket] = await knock(port, `http://127.0.0.1:${port}`);
    let closed = false;
    socket.on('close', () => (closed = true));
    socket.write(masked(1, 'not a message'));
    await expect.poll(() => closed).toBe(true);
  });
});

describe('frames', () => {
  const run = (chunks: Buffer[]): { lines: string[]; pings: number; ended: boolean } => {
    const got = { lines: [] as string[], pings: 0, ended: false };
    const read = readFrames(4096, {
      text: (line) => got.lines.push(line),
      ping: () => got.pings++,
      end: () => (got.ended = true),
    });
    chunks.forEach(read);
    return got;
  };
  it('are put together however they arrive', () => {
    const long = 'ü'.repeat(500);
    const all = Buffer.concat([
      masked(1, 'one'),
      masked(1, 'tw', false),
      masked(9, 'hi'),
      masked(0, 'o'),
      masked(1, long),
    ]);
    const bytes = [...all].map((byte) => Buffer.from([byte]));
    for (const chunks of [[all], bytes]) {
      expect(run(chunks)).toEqual({ lines: ['one', 'two', long], pings: 1, ended: false });
    }
  });
  it('end the line when they are out of order, too long or not masked', () => {
    const wrong = {
      unmasked: frame(1, Buffer.from('hi')),
      binary: masked(2, 'hi'),
      loose: masked(0, 'hi'),
      long: masked(1, 'x'.repeat(5000)),
      endless: Buffer.concat([masked(1, 'x'.repeat(3000), false), masked(0, 'x'.repeat(3000))]),
      huge: Buffer.from([0x81, 0xff, 0, 0, 0, 0, 255, 255, 255, 255]),
    };
    for (const [name, bytes] of Object.entries(wrong)) {
      expect(run([bytes]), name).toEqual({ lines: [], pings: 0, ended: true });
    }
  });
});
