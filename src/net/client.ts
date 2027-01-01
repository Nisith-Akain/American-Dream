/** Finding a world on the network, and the line to it. Runs outside the page, like the server. */
import { createSocket } from 'node:dgram';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { LONGEST_FROM_SERVER, onLines, sendLine } from './lines.ts';
import {
  foundShape,
  fromServer,
  PROTOCOL,
  readLine,
  type Found,
  type FromClient,
  type FromServer,
} from './protocol.ts';
import { isLocal } from './local.ts';
import { SEARCH } from './server.ts';

const CONNECT_MS = 6000;
const PING_MS = 4000;
const GONE_MS = 20_000;

/** Every address that reaches the whole of a network this computer is on. */
export function broadcasts(): string[] {
  const found = new Set(['255.255.255.255', '127.0.0.1']);
  for (const list of Object.values(networkInterfaces())) {
    for (const { family, internal, address, netmask } of list ?? []) {
      if (family !== 'IPv4' || internal || !isLocal(address)) continue;
      const mask = netmask.split('.').map(Number);
      const parts = address.split('.').map((part, i) => Number(part) | (~mask[i]! & 255));
      found.add(parts.join('.'));
    }
  }
  return [...found];
}
/** The address this computer uses to reach others. Asks the system only: nothing is sent. */
const usualAddress = (): Promise<string | null> =>
  new Promise((resolve) => {
    const socket = createSocket({ type: 'udp4' });
    const done = (address: string | null): void => {
      socket.close();
      resolve(address);
    };
    socket.once('error', () => done(null));
    socket.connect(9, '192.0.2.1', () => done(socket.address().address));
  });
/** The addresses to read out to a friend, the likeliest first. */
export async function myAddresses(): Promise<string[]> {
  const usual = await usualAddress();
  const all = Object.values(networkInterfaces()).flatMap((list) =>
    (list ?? [])
      .filter(({ family, internal, address }) => family === 'IPv4' && !internal && isLocal(address))
      .map(({ address }) => address),
  );
  return all.sort((a, b) => Number(b === usual) - Number(a === usual));
}

/** Asks the network who has a world open, again and again, until told to stop. */
export function search(port: number, onFound: (found: Found) => void): () => void {
  const socket = createSocket({ type: 'udp4' });
  let timer: ReturnType<typeof setInterval> | undefined;
  let open = true;
  const stop = (): void => {
    if (!open) return;
    open = false;
    clearInterval(timer);
    socket.close();
  };
  socket.on('error', stop);
  socket.on('message', (message, from) => {
    if (message.length > 1000 || !isLocal(from.address)) return;
    const found = readLine(foundShape, message.toString());
    if (found) onFound({ ...found, address: from.address });
  });
  socket.bind(0, () => {
    if (!open) return;
    socket.setBroadcast(true);
    const shout = (): void => {
      for (const address of broadcasts()) socket.send(SEARCH, port, address, () => undefined);
    };
    shout();
    timer = setInterval(shout, 2000);
  });
  return stop;
}

export interface Line {
  send(message: FromClient): void;
  close(): void;
}
export function connectTo(
  { address, port }: { address: string; port: number },
  hello: Omit<Extract<FromClient, { t: 'join' }>, 't' | 'v'>,
  onMessage: (message: FromServer) => void,
  /** Once, and never after `close` was called. The reason is for the player to read. */
  onEnd: (why: string) => void,
): Line {
  const socket = connect({ host: address, port });
  let ended = false;
  let ready = false;
  let heard = Date.now();
  const end = (why: string): void => {
    if (ended) return;
    ended = true;
    clearTimeout(slow);
    clearInterval(pings);
    socket.destroy();
    onEnd(why);
  };
  const lost = (): void =>
    end(ready ? 'The connection was lost.' : 'Nobody answered there. Is their game still open?');
  const slow = setTimeout(() => !ready && lost(), CONNECT_MS);
  const pings = setInterval(() => {
    if (!ready) return;
    if (Date.now() - heard > GONE_MS) lost();
    else sendLine(socket, { t: 'ping' });
  }, PING_MS);
  socket.setNoDelay(true);
  socket.on('connect', () => {
    ready = true;
    heard = Date.now();
    sendLine(socket, { t: 'join', v: PROTOCOL, ...hello });
  });
  socket.on('error', lost);
  socket.on('close', lost);
  onLines(socket, LONGEST_FROM_SERVER, (line) => {
    heard = Date.now();
    const message = readLine(fromServer, line);
    if (!message || message.t === 'ping' || ended) return;
    if (message.t === 'refused') end(message.why);
    else onMessage(message);
  });
  return {
    send: (message) => {
      if (ready && !ended) sendLine(socket, message);
    },
    close: () => {
      if (ended) return;
      ended = true;
      clearTimeout(slow);
      clearInterval(pings);
      socket.end();
      setTimeout(() => socket.destroy(), 300).unref();
    },
  };
}
