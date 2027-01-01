/**
 * The world other people on the network can join. It runs inside the game of whoever started it.
 * It knows who may be here and passes on where they are and what they say. Every life is still
 * played, and saved, on its own player's computer.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createSocket, type Socket as Udp } from 'node:dgram';
import { createServer, type Server, type Socket } from 'node:net';
import { onLines, sendLine } from './lines.ts';
import { isLocal } from './local.ts';
import {
  fromClient,
  LONGEST_LINE,
  MOST_PLAYERS,
  PROTOCOL,
  readLine,
  type Chat,
  type FromClient,
  type FromServer,
  type Player,
  type Rules,
  type World,
} from './protocol.ts';
import { createWeb, type Greet, type Pages, type Wire } from './web.ts';

export { isLocal } from './local.ts';

const TALK_WITHIN_MS = 10_000;
const PING_MS = 4000;
const GONE_MS = 20_000;
const MOST_WAITING = 6;
const CHAT_KEPT = 50;
/** Messages a second, and chat lines in ten seconds. More than that is not a person playing. */
const MOST_MESSAGES = 60;
const MOST_CHAT = 12;
/** Connections at once, of every kind. A browser opens several for one page. */
const MOST_LINES = 100;
const MOST_LINES_EACH = 24;

export interface HostOptions {
  world: World;
  rules: Rules;
  /** Hashes of the passes of people who were let in before. */
  passes: readonly string[];
  /** Proves that a connection is the game that started this server. */
  hostKey: string;
  port: number;
  searchPort: number;
  /** The game's own page, for people who join with a browser. Without it they cannot. */
  pages?: Pages | null;
  /** Someone was let in or removed, so what is kept on disk changes. */
  onPasses(passes: string[]): void;
}
export interface Host {
  port: number;
  /** False when another program already answers searches on this computer. */
  findable: boolean;
  close(): Promise<void>;
}
interface Guest {
  id: string;
  wire: Wire;
  address: string;
  state: 'new' | 'waiting' | 'in';
  player: Player;
  pass: string | null;
  heard: number;
  messages: number;
  chat: number[];
}

export const hashPass = (pass: string): string => createHash('sha256').update(pass).digest('hex');
const newId = (): string => randomBytes(6).toString('hex');
export const newSecret = (): string => randomBytes(16).toString('hex');
const same = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function startServer(options: HostOptions): Promise<Host> {
  const { world, hostKey } = options;
  let rules = options.rules;
  const passes = new Set(options.passes);
  const guests = new Map<string, Guest>();
  const chat: Chat[] = [];

  const present = (): Guest[] => [...guests.values()].filter((g) => g.state === 'in');
  const waiting = (): Guest[] => [...guests.values()].filter((g) => g.state === 'waiting');
  const hosts = (): Guest[] => present().filter((g) => g.player.host);
  const send = (guest: Guest, message: FromServer): void => guest.wire.send(message);
  const tell = (message: FromServer, except: Guest | null = null): void => {
    for (const guest of present()) if (guest !== except) send(guest, message);
  };
  const say = (line: Chat): void => {
    chat.push(line);
    if (chat.length > CHAT_KEPT) chat.shift();
    tell({ t: 'chat', chat: line });
  };
  const news = (text: string): void => say({ from: null, name: '', text });
  const refuse = (guest: Guest, why: string): void => {
    send(guest, { t: 'refused', why });
    guest.wire.end();
    drop(guest);
  };

  function drop(guest: Guest): void {
    if (!guests.delete(guest.id)) return;
    if (guest.state === 'waiting') for (const h of hosts()) send(h, { t: 'unask', id: guest.id });
    if (guest.state !== 'in') return;
    tell({ t: 'left', id: guest.id });
    news(`${guest.player.name} left.`);
  }

  function letIn(guest: Guest, known: boolean): void {
    if (present().length >= MOST_PLAYERS) {
      refuse(guest, 'This world is full.');
      return;
    }
    const taken = new Set(present().map((g) => g.player.name.toLowerCase()));
    const { name } = guest.player;
    for (let n = 2; taken.has(guest.player.name.toLowerCase()); n++) {
      guest.player.name = `${name.slice(0, 15).trim()} (${n})`;
    }
    guest.pass ??= newSecret();
    if (!guest.player.host) {
      passes.add(hashPass(guest.pass));
      options.onPasses([...passes]);
    }
    guest.state = 'in';
    send(guest, {
      t: 'welcome',
      you: guest.id,
      host: guest.player.host,
      pass: guest.pass,
      world,
      rules,
      players: present()
        .filter((g) => g !== guest)
        .map((g) => g.player),
      chat,
    });
    tell({ t: 'joined', player: guest.player }, guest);
    news(`${guest.player.name} ${known ? 'is back' : 'joined'}.`);
    if (!guest.player.host) return;
    for (const g of waiting()) ask(guest, g);
  }
  function ask(host: Guest, { id, player, address }: Guest): void {
    send(host, { t: 'ask', id, name: player.name, look: player.look, address });
  }

  function join(guest: Guest, message: Extract<FromClient, { t: 'join' }>): void {
    if (message.v !== PROTOCOL) {
      refuse(guest, 'You have a different version of the game than they do.');
      return;
    }
    guest.player.name = message.name;
    guest.player.look = message.look;
    if (message.host !== null) {
      if (!same(message.host, hostKey)) {
        refuse(guest, 'That did not work.');
        return;
      }
      guest.player.host = true;
      letIn(guest, false);
      return;
    }
    const known = message.pass !== null && passes.has(hashPass(message.pass));
    if (known) {
      guest.pass = message.pass;
      // The same person again, after their connection broke: the old one is not them any more.
      for (const old of present()) {
        if (old.pass !== guest.pass) continue;
        old.wire.destroy();
        drop(old);
      }
      letIn(guest, true);
      return;
    }
    if (present().length >= MOST_PLAYERS) {
      refuse(guest, 'This world is full.');
      return;
    }
    if (waiting().length >= MOST_WAITING) {
      refuse(guest, 'Too many people are asking at once. Try again in a moment.');
      return;
    }
    guest.state = 'waiting';
    send(guest, { t: 'asking' });
    for (const host of hosts()) ask(host, guest);
  }

  function lead(message: FromClient): void {
    if (message.t === 'rules') {
      rules = message.rules;
      tell({ t: 'rules', rules });
      return;
    }
    if (message.t !== 'answer' && message.t !== 'remove') return;
    const other = guests.get(message.id);
    if (!other || other.player.host) return;
    if (message.t === 'answer') {
      if (other.state !== 'waiting') return;
      if (message.yes) letIn(other, false);
      else refuse(other, 'They said no this time.');
      return;
    }
    if (other.state !== 'in') return;
    // Their pass no longer opens the door: to come back they have to ask.
    if (other.pass) passes.delete(hashPass(other.pass));
    options.onPasses([...passes]);
    refuse(other, 'You were removed from this world.');
  }

  function hear(guest: Guest, message: FromClient): void {
    if (guest.state === 'new') {
      if (message.t === 'join') join(guest, message);
      return;
    }
    if (guest.state !== 'in') return;
    switch (message.t) {
      case 'spot':
        guest.player.spot = message.spot;
        tell({ t: 'spot', id: guest.id, spot: message.spot }, guest);
        return;
      case 'life':
        guest.player.life = message.life;
        tell({ t: 'life', id: guest.id, life: message.life }, guest);
        return;
      case 'say': {
        const now = Date.now();
        guest.chat = guest.chat.filter((at) => now - at < 10_000);
        if (guest.chat.length >= MOST_CHAT) return;
        guest.chat.push(now);
        say({ from: guest.id, name: guest.player.name, text: message.text });
        return;
      }
      default:
        if (guest.player.host) lead(message);
    }
  }

  const greet: Greet = (wire, address) => {
    const strangers = [...guests.values()].filter((g) => g.state !== 'in');
    if (
      strangers.length >= MOST_WAITING * 2 ||
      strangers.filter((g) => g.address === address).length >= 3
    ) {
      return null;
    }
    const id = newId();
    const guest: Guest = {
      ...{ id, wire, address, state: 'new', pass: null, heard: Date.now(), messages: 0 },
      ...{ chat: [], player: { id, name: '?', look: 0, host: false, spot: null, life: null } },
    };
    guests.set(id, guest);
    const late = setTimeout(() => guest.state === 'new' && wire.destroy(), TALK_WITHIN_MS);
    return {
      hear: (line) => {
        guest.heard = Date.now();
        // Whatever is over the limit is not passed on. The count starts again every second.
        if (++guest.messages > MOST_MESSAGES) return;
        const message = readLine(fromClient, line);
        if (message) hear(guest, message);
        // The first words show whether this is the game at all.
        else if (guest.state === 'new') wire.destroy();
      },
      gone: () => {
        clearTimeout(late);
        drop(guest);
      },
    };
  };
  /** Another copy of the game, on a line of its own. */
  function fromGame(socket: Socket, address: string): void {
    const wire: Wire = {
      send: (message) => sendLine(socket, message),
      end: () => void socket.end(),
      destroy: () => void socket.destroy(),
    };
    const player = greet(wire, address);
    if (!player) {
      socket.destroy();
      return;
    }
    socket.setNoDelay(true);
    onLines(socket, LONGEST_LINE, player.hear);
    socket.on('close', player.gone);
  }

  const about = () => ({
    ...{ game: 'american-dream', v: PROTOCOL, port, most: MOST_PLAYERS },
    world: { id: world.id, name: world.name, cityId: world.cityId, size: world.size },
    players: present().length,
  });
  const web = options.pages ? createWeb(options.pages, about, greet) : null;
  const lines = new Map<Socket, string>();

  function connected(socket: Socket): void {
    const address = (socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    const same = [...lines.values()].filter((one) => one === address).length;
    if (!isLocal(address) || lines.size >= MOST_LINES || same >= MOST_LINES_EACH) {
      socket.destroy();
      return;
    }
    lines.set(socket, address);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => lines.delete(socket));
    if (!web) {
      fromGame(socket, address);
      return;
    }
    // Browsers and games come in by one door. The first word tells them apart.
    const silent = setTimeout(() => socket.destroy(), TALK_WITHIN_MS);
    socket.on('close', () => clearTimeout(silent));
    socket.once('data', (first: Buffer) => {
      clearTimeout(silent);
      socket.pause();
      socket.unshift(first);
      if (/^(GET|HEAD) /.test(first.toString('latin1', 0, 5))) web.take(socket);
      else fromGame(socket, address);
      process.nextTick(() => socket.resume());
    });
  }

  const server = createServer(connected);
  const port = await listen(server, options.port);
  const search = await answerSearches(options.searchPort, about);
  const eachSecond = setInterval(() => {
    for (const guest of guests.values()) guest.messages = 0;
  }, 1000);
  const pings = setInterval(() => {
    for (const guest of guests.values()) {
      if (Date.now() - guest.heard > GONE_MS) guest.wire.destroy();
      else if (guest.state !== 'new') send(guest, { t: 'ping' });
    }
  }, PING_MS);

  let closing: Promise<void> | null = null;
  return {
    port,
    findable: search !== null,
    close: () =>
      (closing ??= new Promise((resolve) => {
        clearInterval(eachSecond);
        clearInterval(pings);
        search?.close();
        for (const guest of [...guests.values()]) {
          guests.delete(guest.id);
          send(guest, { t: 'refused', why: 'The world was closed.' });
          guest.wire.end();
        }
        setTimeout(() => lines.forEach((_, socket) => socket.destroy()), 300).unref();
        server.close(() => resolve());
      })),
  };
}

/** The usual port, or one of the next few if something else is using it. */
function listen(server: Server, first: number): Promise<number> {
  return new Promise((resolve, reject) => {
    let port = first;
    const attempt = (): void => void server.listen({ port, host: '0.0.0.0' });
    server.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EADDRINUSE' || first === 0 || port >= first + 9) reject(error);
      else {
        port++;
        attempt();
      }
    });
    server.once('listening', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address ? address.port : port);
    });
    attempt();
  });
}

export const SEARCH = 'american-dream?';
function answerSearches(port: number, answer: () => object): Promise<Udp | null> {
  return new Promise((resolve) => {
    const socket = createSocket({ type: 'udp4' });
    socket.once('error', () => {
      socket.close();
      resolve(null);
    });
    socket.on('message', (message, from) => {
      if (message.toString() !== SEARCH || !isLocal(from.address)) return;
      socket.send(JSON.stringify(answer()), from.port, from.address);
    });
    socket.bind(port, '0.0.0.0', () => {
      socket.on('error', () => undefined);
      resolve(socket);
    });
  });
}
