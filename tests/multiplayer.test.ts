import { connect } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data/load.ts';
import { connectTo, search, type Line } from '../src/net/client.ts';
import {
  chatText,
  fromClient,
  playerName,
  readLine,
  type Found,
  type FromServer,
  type Player,
} from '../src/net/protocol.ts';
import { isLocal, newSecret, startServer, type Host } from '../src/net/server.ts';
import { waitingFor } from '../src/net/together.ts';
import type { GameState } from '../src/sim/core/types.ts';
import { startRun } from '../src/sim/index.ts';

const open: { close(): unknown }[] = [];
afterEach(async () => {
  for (const one of open.splice(0).reverse()) await one.close();
});

interface Someone extends Line {
  heard: FromServer[];
  ended: string[];
  /** The next message of a kind, or the first one that has already come. */
  hear<T extends FromServer['t']>(t: T, nth?: number): Promise<Extract<FromServer, { t: T }>>;
}
async function until<T>(read: () => T | undefined, what: string): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const value = read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Never happened: ${what}`);
}
function enter(port: number, name: string, pass: string | null = null, host: string | null = null) {
  const heard: FromServer[] = [];
  const ended: string[] = [];
  const line = connectTo(
    { address: '127.0.0.1', port },
    { name, look: 1, pass, host },
    (message) => heard.push(message),
    (why) => ended.push(why),
  );
  const someone: Someone = {
    ...line,
    heard,
    ended,
    hear: (t, nth = 0) =>
      until(() => heard.filter((m) => m.t === t)[nth] as never, `${name} hears ${t}`),
  };
  open.push(someone);
  return someone;
}
const hostKey = newSecret();
const world = {
  ...{ id: 'abc123', name: "Ana's world", cityId: 'phoenix', seed: 'shared' },
  size: 'metro' as const,
};
let kept: string[] = [];
async function serve(passes: string[] = [], searchPort = 0): Promise<Host> {
  const host = await startServer({
    ...{ world, rules: { together: true }, passes, hostKey, port: 0, searchPort },
    onPasses: (now) => (kept = now),
  });
  open.push(host);
  return host;
}
async function party(): Promise<{ host: Host; ana: Someone; ben: Someone; pass: string }> {
  const host = await serve();
  const ana = enter(host.port, 'Ana', null, hostKey);
  await ana.hear('welcome');
  const ben = enter(host.port, 'Ben');
  ana.send({ t: 'answer', id: (await ana.hear('ask')).id, yes: true });
  const { pass } = await ben.hear('welcome');
  return { host, ana, ben, pass };
}

describe('getting in', () => {
  it('asks the host, and only lets someone in after a yes', async () => {
    const host = await serve();
    const ana = enter(host.port, 'Ana', null, hostKey);
    expect((await ana.hear('welcome')).host).toBe(true);
    const ben = enter(host.port, 'Ben');
    await ben.hear('asking');
    const asked = await ana.hear('ask');
    expect(asked).toMatchObject({ name: 'Ben', look: 1, address: '127.0.0.1' });
    // Knocking is not being in: nothing said or done at the door reaches anybody.
    ben.send({ t: 'say', text: 'let me in' });
    ben.send({ t: 'answer', id: asked.id, yes: true });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(ben.heard.some((m) => m.t === 'welcome')).toBe(false);
    expect(ana.heard.some((m) => m.t === 'chat' && m.chat.text === 'let me in')).toBe(false);

    ana.send({ t: 'answer', id: asked.id, yes: true });
    const welcome = await ben.hear('welcome');
    expect(welcome).toMatchObject({ host: false, world });
    expect(welcome.players.map((p) => p.name)).toEqual(['Ana']);
    expect((await ana.hear('joined')).player.name).toBe('Ben');
  });

  it('turns people away after a no', async () => {
    const host = await serve();
    const ana = enter(host.port, 'Ana', null, hostKey);
    const ben = enter(host.port, 'Ben');
    ana.send({ t: 'answer', id: (await ana.hear('ask')).id, yes: false });
    expect(await until(() => ben.ended[0], 'Ben is told')).toMatch(/no/);
    expect(ben.heard.some((m) => m.t === 'welcome')).toBe(false);
  });

  it('tells the host when someone gives up at the door', async () => {
    const host = await serve();
    const ana = enter(host.port, 'Ana', null, hostKey);
    const ben = enter(host.port, 'Ben');
    const { id } = await ana.hear('ask');
    ben.close();
    expect((await ana.hear('unask')).id).toBe(id);
  });

  it('knows people who were in before, until they are removed', async () => {
    const { host, ana, ben, pass } = await party();
    ben.close();
    await ana.hear('left');
    const again = enter(host.port, 'Ben', pass);
    await again.hear('welcome');
    expect(ana.heard.filter((m) => m.t === 'ask')).toHaveLength(1);
    // What is kept on disk does not contain the pass itself.
    expect(kept).toHaveLength(1);
    expect(kept[0]).not.toBe(pass);

    ana.send({ t: 'remove', id: (await ana.hear('joined', 1)).player.id });
    await until(() => again.ended[0], 'Ben is told');
    const third = enter(host.port, 'Ben', pass);
    await third.hear('asking');
    expect(third.heard.some((m) => m.t === 'welcome')).toBe(false);
  });

  it('does not make a host of someone who only says so', async () => {
    const host = await serve();
    const eve = enter(host.port, 'Eve', null, newSecret());
    await until(() => eve.ended[0], 'Eve is refused');
    expect(eve.heard).toEqual([]);
  });

  it('gives two players with one name different names', async () => {
    const { host, ana } = await party();
    enter(host.port, 'ben');
    ana.send({ t: 'answer', id: (await ana.hear('ask', 1)).id, yes: true });
    expect((await ana.hear('joined', 1)).player.name).toBe('ben (2)');
  });
});

describe('being there', () => {
  it('passes on places and chat', async () => {
    const { ana, ben } = await party();
    const spot = { x: 10, y: 20, face: 2, flip: true, room: null, car: null, asleep: false };
    ben.send({ t: 'spot', spot });
    expect((await ana.hear('spot')).spot).toEqual(spot);
    ana.send({ t: 'say', text: 'hi Ben' });
    const line = await until(
      () => ben.heard.find((m) => m.t === 'chat' && m.chat.text === 'hi Ben'),
      'Ben reads it',
    );
    expect(line).toMatchObject({ chat: { name: 'Ana' } });
  });

  it('leaves the rules and the door to the host', async () => {
    const { ana, ben } = await party();
    const { you } = await ana.hear('welcome');
    ben.send({ t: 'rules', rules: { together: false } });
    ben.send({ t: 'remove', id: you });
    ben.send({ t: 'say', text: 'done' });
    await until(() => ana.heard.find((m) => m.t === 'chat' && m.chat.text === 'done'), 'done');
    expect(ana.ended).toEqual([]);
    expect(ana.heard.some((m) => m.t === 'rules')).toBe(false);
    ana.send({ t: 'rules', rules: { together: false } });
    expect((await ben.hear('rules')).rules.together).toBe(false);
  });

  it('stops a flood of chat', async () => {
    const { ana, ben } = await party();
    for (let i = 0; i < 40; i++) ben.send({ t: 'say', text: `spam ${i}` });
    ana.send({ t: 'say', text: 'after' });
    await until(() => ana.heard.find((m) => m.t === 'chat' && m.chat.text === 'after'), 'after');
    const spam = ana.heard.filter((m) => m.t === 'chat' && m.chat.text.startsWith('spam'));
    expect(spam.length).toBeLessThanOrEqual(12);
  });

  it('tells everybody when the world closes', async () => {
    const { host, ben } = await party();
    await host.close();
    expect(await until(() => ben.ended[0], 'Ben is told')).toBe('The world was closed.');
  });
});

describe('strangers on the line', () => {
  it.each(['GET / HTTP/1.1\r\n\r\n', 'x'.repeat(9000), '{"t":"join"}\n', '[[[[\n'])(
    'hangs up on %.20s',
    async (text) => {
      const host = await serve();
      const socket = connect(host.port, '127.0.0.1');
      let closed = false;
      socket.on('close', () => (closed = true)).on('error', () => undefined);
      socket.write(text);
      await until(() => closed || undefined, 'the line is cut');
    },
  );
  it('only listens to local networks', () => {
    for (const address of ['127.0.0.1', '192.168.1.4', '10.0.0.9', '172.20.1.1', '::1'])
      expect(isLocal(address), address).toBe(true);
    for (const address of ['8.8.8.8', '172.32.0.1', '192.169.1.1', '100.10.0.1', '', 'fe80::1'])
      expect(isLocal(address), address).toBe(false);
  });
  it('cleans names and chat', () => {
    expect(playerName.parse('  A\u0000na\u202e  B ')).toBe('A na B');
    expect(playerName.parse('x'.repeat(50))).toHaveLength(20);
    expect(playerName.safeParse(' \n ').success).toBe(false);
    expect(chatText.safeParse('\u200b').success).toBe(false);
    expect(chatText.parse('y'.repeat(500))).toHaveLength(240);
    expect(readLine(fromClient, '{"t":"spot","spot":{"x":1e99}}')).toBeNull();
  });
});

it('is found by a search on the same network', async () => {
  const port = 47_900 + Math.floor(Math.random() * 90);
  const host = await serve([], port);
  expect(host.findable).toBe(true);
  const found: Found[] = [];
  open.push({ close: search(port, (one) => found.push(one)) });
  const first = await until(() => found[0], 'found');
  expect(first).toMatchObject({ port: host.port, world: { name: "Ana's world" }, players: 0 });
  // The seed is for people who were let in.
  expect(first.world).not.toHaveProperty('seed');
});

describe('one world', () => {
  const data = loadGameData();
  const live = (name: string, shared: boolean, busy: boolean) => {
    const engine = startRun(data, { seed: 'same', cityId: 'phoenix', name, shared });
    /** The world on the morning of each day this player lived to see. */
    const days = new Map<number, unknown>();
    for (let hour = 0; hour < 70 * 24; hour++) {
      const state = engine.getState() as GameState;
      if (state.ending) break;
      for (let choice = 0; choice < 6 && state.events.pending; choice++) {
        engine.dispatch({ type: 'choose', choice });
      }
      // Kept alive by hand: this is about the city and not about surviving in it.
      Object.assign(state.player.needs, { food: 80, sleep: 80, health: 80, calm: 80 });
      // Two different lives: one keeps talking to people and buying things.
      if (busy && hour % 5 === 0) engine.dispatch({ type: 'greet' });
      if (busy && hour % 24 === 9) engine.dispatch({ type: 'buy_groceries' });
      engine.advance(1);
      if (state.hour % 24 !== 0) continue;
      const { stocks, priceIndex, phase, fundPrice, headlines } = state.economy;
      const air = state.world;
      days.set(
        state.hour / 24,
        structuredClone({ air, stocks, priceIndex, phase, fundPrice, headlines }),
      );
    }
    return days;
  };
  it('has the same weather, prices and stocks for everybody', () => {
    const [ana, ben] = [live('Ana', true, false), live('Ben', true, true)];
    const both = [...ana.keys()].filter((day) => ben.has(day));
    // Long enough for the first of a month, when the economy moves.
    expect(both.length).toBeGreaterThan(35);
    for (const day of both) expect(ana.get(day), `day ${day}`).toEqual(ben.get(day));
  });
  it('leaves a life alone with its own luck', () => {
    expect(live('Ana', false, false)).not.toEqual(live('Ana', true, false));
  });
});

describe('keeping the days together', () => {
  const on = (day: number, away = false): Player => ({
    ...{ id: 'a', name: 'Ana', look: 0, host: false, spot: null },
    life: { day, hour: 8, place: null, away },
  });
  it('waits for people a little behind', () => {
    expect(waitingFor(5, [on(4), on(5), on(6)])).toHaveLength(1);
    expect(waitingFor(5, [on(2)])).toHaveLength(1);
  });
  it('does not wait for people who are away, or who joined much later', () => {
    expect(waitingFor(5, [on(4, true), on(1), { ...on(4), life: null }])).toHaveLength(0);
  });
});
