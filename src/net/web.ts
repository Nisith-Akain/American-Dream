/**
 * The way in through a web browser. The game that hosts a world also hands out its own page, on the
 * same port, and speaks WebSocket with that page. Nothing here is reached from outside the network:
 * the server has already turned those connections away.
 */
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { LONGEST_LINE, WORLD_TAG } from './protocol.ts';
import { isLocal } from './local.ts';

export interface Page {
  body: Uint8Array;
  type: string;
}
/** Finds a file of the game by its path, or null when there is none. */
export type Pages = (path: string) => Promise<Page | null>;

/** One line to a player, whatever it is made of. */
export interface Wire {
  send(message: object): void;
  end(): void;
  destroy(): void;
}
export interface Listener {
  hear(line: string): void;
  gone(): void;
}
/** Takes a player in, or returns null when there is no room for another stranger. */
export type Greet = (wire: Wire, address: string) => Listener | null;

const zip = promisify(gzip);
/** More waiting than this, and the other end is not reading. */
const MOST_UNREAD = 4_000_000;

/**
 * The address the browser was given has to be a number on this network. A web page elsewhere could
 * otherwise point a name of its own at this computer and talk to the game as if it were ours.
 */
export function goodHost(host: string | undefined): host is string {
  const match = /^(\[::1\]|localhost|[\d.]+)(?::\d{1,5})?$/.exec(host ?? '');
  return match !== null && (match[1] === 'localhost' || match[1] === '[::1]' || isLocal(match[1]!));
}
const escaped = (text: string): string =>
  text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

/** Reads the frames of one WebSocket. Anything out of order ends it. */
export function readFrames(
  most: number,
  on: { text(line: string): void; ping(body: Buffer): void; end(): void },
): (chunk: Buffer) => void {
  let rest: Buffer = Buffer.alloc(0);
  let parts: Buffer[] | null = null;
  let size = 0;
  let over = false;
  const stop = (): void => {
    over = true;
    on.end();
  };
  return (chunk) => {
    rest = Buffer.concat([rest, chunk]);
    while (!over && rest.length >= 2) {
      const [first, second] = [rest[0]!, rest[1]!];
      const last = (first & 0x80) !== 0;
      const kind = first & 0x0f;
      let length = second & 0x7f;
      let at = 2;
      if (length === 126) {
        if (rest.length < 4) return;
        length = rest.readUInt16BE(2);
        at = 4;
      }
      // Pages always mask what they send. No message of the game needs the longest kind of frame.
      if ((first & 0x70) !== 0 || (second & 0x80) === 0 || length === 127 || length > most) {
        stop();
        return;
      }
      if (rest.length < at + 4 + length) return;
      const mask = rest.subarray(at, at + 4);
      const body = Buffer.from(rest.subarray(at + 4, at + 4 + length));
      for (let i = 0; i < body.length; i++) body[i]! ^= mask[i % 4]!;
      rest = rest.subarray(at + 4 + length);
      if (kind >= 8) {
        if (!last || length > 125 || kind === 8 || kind > 10) {
          stop();
          return;
        }
        if (kind === 9) on.ping(body);
        continue;
      }
      // A message starts as text, and only its later parts have no kind of their own.
      if (kind !== (parts === null ? 1 : 0)) {
        stop();
        return;
      }
      parts = [...(parts ?? []), body];
      size += length;
      if (size > most || parts.length > 64) {
        stop();
        return;
      }
      if (!last) continue;
      const whole = Buffer.concat(parts).toString('utf8');
      parts = null;
      size = 0;
      on.text(whole);
    }
  };
}
export function frame(kind: number, body: Buffer): Buffer {
  const { length } = body;
  const head = Buffer.alloc(length < 126 ? 2 : length < 65_536 ? 4 : 10);
  head[0] = 0x80 | kind;
  if (length < 126) head[1] = length;
  else if (length < 65_536) {
    head[1] = 126;
    head.writeUInt16BE(length, 2);
  } else {
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([head, body]);
}

export interface Web {
  /** Hands over a connection whose first words were those of a browser. */
  take(socket: Socket): void;
  close(): void;
}
export function createWeb(pages: Pages, about: () => object, greet: Greet): Web {
  const zipped = new Map<string, Buffer>();

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { host } = request.headers;
    const plain = (code: number, text: string): void => {
      response.writeHead(code, {
        'content-type': 'text/plain; charset=utf-8',
        'x-content-type-options': 'nosniff',
      });
      response.end(text);
    };
    if (!goodHost(host)) return plain(403, 'Use the address the host gave you.');
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url ?? '/', 'http://game').pathname);
    } catch {
      return plain(400, 'That is not an address.');
    }
    const front = path === '/' || path === '/index.html';
    const page = await pages(front ? '/index.html' : path);
    if (!page) return plain(404, 'There is nothing here.');
    let body: Uint8Array = page.body;
    if (front) {
      // How the page knows that it was handed out by a world, and by which.
      const tag = `<meta name="${WORLD_TAG}" content="${escaped(JSON.stringify(about()))}" />`;
      body = Buffer.from(Buffer.from(body).toString('utf8').replace('<head>', `<head>${tag}`));
    }
    const headers: Record<string, string> = {
      'content-type': page.type,
      // The names of the other files change whenever they do.
      'cache-control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-store',
      'content-security-policy': [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self'",
        "img-src 'self' data: blob:",
        `connect-src 'self' ws://${host}`,
        ...["base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"],
      ].join('; '),
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    };
    if (/\bgzip\b/.test(String(request.headers['accept-encoding'])) && body.length > 1000) {
      let small = front ? undefined : zipped.get(path);
      if (!small) {
        small = await zip(body);
        if (!front) zipped.set(path, small);
      }
      body = small;
      headers['content-encoding'] = 'gzip';
    }
    response.writeHead(200, { ...headers, 'content-length': String(body.length) });
    response.end(request.method === 'HEAD' ? undefined : body);
  }

  const server = createServer(
    { maxHeaderSize: 16_384, headersTimeout: 10_000, requestTimeout: 15_000 },
    (request, response) => {
      answer(request, response).catch(() => response.destroy());
    },
  );
  server.on('clientError', (_, socket) => socket.destroy());

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const { host, origin } = request.headers;
    const key = request.headers['sec-websocket-key'];
    const address = (request.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    if (
      request.url !== '/world' ||
      !goodHost(host) ||
      // Only the page that came from here. Any other site the player has open is not.
      origin !== `http://${host}` ||
      request.headers['sec-websocket-version'] !== '13' ||
      !key
    ) {
      socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n');
      return;
    }
    const write = (kind: number, body: Buffer): void => {
      if (socket.destroyed || !socket.writable) return;
      if (socket.writableLength > MOST_UNREAD) socket.destroy();
      else socket.write(frame(kind, body));
    };
    const player = greet(
      {
        send: (message) => write(1, Buffer.from(JSON.stringify(message))),
        end: () => {
          write(8, Buffer.from([0x03, 0xe8]));
          socket.end();
        },
        destroy: () => socket.destroy(),
      },
      address,
    );
    if (!player) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nconnection: close\r\n\r\n');
      return;
    }
    request.socket.setNoDelay(true);
    request.socket.setTimeout(0);
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`,
    );
    const read = readFrames(LONGEST_LINE, {
      text: (line) => player.hear(line),
      ping: (body) => write(10, body),
      end: () => socket.destroy(),
    });
    socket.on('data', read);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => player.gone());
    if (head.length > 0) read(head);
  });

  return {
    take: (socket) => void server.emit('connection', socket),
    close: () => server.closeAllConnections(),
  };
}
