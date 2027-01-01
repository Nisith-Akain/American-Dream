import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../src/sim/core/save.ts';
import type { Action, Engine, GameState } from '../src/sim/core/types.ts';
import { resumeRun, startRun } from '../src/sim/index.ts';
import { BOT_IDS, playBot, type BotId } from '../tools/bots.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();

type Input = { dispatch: Action } | { advance: number };

/** Plays a whole run with a bot and keeps every input it sent to the engine. */
function record(bot: BotId, city: string, seed: string) {
  const inputs: Input[] = [];
  let wrapped = false;
  const run = playBot(data, bot, city, seed, (engine) => {
    if (wrapped) return;
    wrapped = true;
    const { dispatch, advance } = engine;
    engine.dispatch = (action) => {
      inputs.push({ dispatch: structuredClone(action) });
      dispatch(action);
    };
    engine.advance = (hours) => {
      inputs.push({ advance: hours });
      advance(hours);
    };
  });
  return { run, inputs, options: { seed, cityId: city, name: 'Bot' } };
}

const send = (engine: Engine, input: Input): void => {
  if ('dispatch' in input) engine.dispatch(input.dispatch);
  else engine.advance(input.advance);
};

const cities = Object.keys(data.cities).sort();
const runs = BOT_IDS.map((bot, i) => record(bot, cities[i % cities.length]!, `determinism-${bot}`));

describe('same seed, same inputs', () => {
  it.each(runs)('$run.bot: a second run ends in a deeply equal state', ({ run }) => {
    const again = playBot(data, run.bot, run.state.cityId, run.state.seed);
    expect(again.state).toStrictEqual(run.state);
  });

  it.each(runs)('$run.bot: replaying the recorded inputs gives the same state', (recorded) => {
    const engine = startRun(data, recorded.options);
    for (const input of recorded.inputs) send(engine, input);
    expect(engine.getState()).toStrictEqual(recorded.run.state);
  });
});

/** What kind of moment a save is taken in. */
function situations(state: Readonly<GameState>): string[] {
  const found: string[] = [`mode:${state.mode}`];
  if (state.player.activity) found.push('mid-activity');
  if (state.player.activity?.ref === 'hospital') found.push('hospital');
  if (state.events.pending) found.push('event pending');
  if (state.player.housing.eviction) found.push('eviction running');
  return found;
}

/** Replays a run, reloading from a save at many points. Returns where it was cut. */
function replayWithReloads(recorded: (typeof runs)[number]): Set<string> {
  let engine = startRun(data, recorded.options);
  const cut = new Map<string, number>();
  let steps = 0;
  const maybeReload = (): void => {
    const state = engine.getState();
    const now = situations(state);
    steps++;
    // Every 97th step, plus the first few times each kind of situation turns up.
    if (steps % 97 !== 0 && !now.some((kind) => (cut.get(kind) ?? 0) < 5)) return;
    for (const kind of now) cut.set(kind, (cut.get(kind) ?? 0) + 1);
    engine = resumeRun(data, deserialize(serialize(state)));
  };
  for (const input of recorded.inputs) {
    if ('dispatch' in input) {
      send(engine, input);
      maybeReload();
    } else {
      // Hour by hour, so that saves can land in the middle of an activity.
      for (let hour = 0; hour < input.advance; hour++) {
        engine.advance(1);
        maybeReload();
      }
    }
  }
  expect(engine.getState()).toStrictEqual(recorded.run.state);
  return new Set(cut.keys());
}

describe('save and resume', () => {
  it('continues exactly as if never saved, wherever the cut falls', () => {
    const seen = new Set<string>();
    for (const recorded of runs) for (const kind of replayWithReloads(recorded)) seen.add(kind);
    for (const kind of ['mid-activity', 'event pending', 'mode:day', 'mode:week', 'mode:month']) {
      expect([...seen]).toContain(kind);
    }
  });

  it('survives a save in the middle of a hospital stay', () => {
    const start = () => {
      const engine = startRun(data, { seed: 'ward', cityId: cities[0]! });
      const state = engine.getState() as GameState;
      state.player.needs.health = 0.1;
      state.player.needs.food = 5;
      engine.advance(1);
      return engine;
    };
    const straight = start();
    expect(straight.getState().player.activity?.ref).toBe('hospital');
    const reloaded = resumeRun(data, deserialize(serialize(start().getState())));
    straight.advance(100);
    reloaded.advance(100);
    expect(reloaded.getState()).toStrictEqual(straight.getState());
  });
});

describe('the simulation is sealed off', () => {
  const root = new URL('../src/sim/', import.meta.url);
  const sources = (readdirSync(root, { recursive: true }) as string[]).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
  );

  it('never uses Math.random, Date, the DOM or Phaser', () => {
    expect(sources.length).toBeGreaterThan(15);
    const banned =
      /Math\.random|\bDate\b\s*[.(]|new Date\b|\b(window|document|localStorage|navigator)\s*\.|from ['"]phaser|from ['"][./]*(game|ui)\//;
    for (const file of sources) {
      const code = readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(code.match(banned)?.[0], file).toBeUndefined();
    }
  });
});

/** Every value in the state, with the path to it. */
function walk(value: unknown, path: string, visit: (v: unknown, path: string) => void): void {
  visit(value, path);
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`, visit);
  }
}

const MONEY =
  /\.(cash|bank|savings|balance|amount|minPayment|rent|owed|deposit|homeValue|unpaidGross|hourlyWage|invested|weekRevenue|lastProfit|taxesPaid|netWorth|loan)$|\.(ledgerArchive\.[^.]+\.[^.]+|incomeByDay\.\d+|netWorthHistory\.\d+\.value)$/;

function problems(state: Readonly<GameState>): string[] {
  const found: string[] = [];
  walk(state, 'state', (value, path) => {
    if (value === undefined) found.push(`${path} is undefined`);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) found.push(`${path} is ${value}`);
      else if (MONEY.test(path) && !Number.isInteger(value)) found.push(`${path} = ${value}`);
    }
  });
  const { finance, player } = state;
  for (const key of ['cash', 'bank', 'savings'] as const) {
    if (finance[key] < 0) found.push(`${key} is negative`);
  }
  for (const [need, value] of Object.entries(player.needs)) {
    if (value < 0 || value > 100) found.push(`${need} = ${value}`);
  }
  for (const [skill, value] of Object.entries(player.skills)) {
    if (value < 0 || value > 100) found.push(`${skill} = ${value}`);
  }
  if (finance.credit < 300 || finance.credit > 850) found.push(`credit = ${finance.credit}`);
  return found;
}

describe('state stays sane through full runs', () => {
  it.each(BOT_IDS)('%s', (bot) => {
    let steps = 0;
    const bad: string[] = [];
    const run = playBot(data, bot, cities[1 % cities.length]!, `sane-${bot}`, (engine) => {
      if (steps++ % 50 === 0 && bad.length === 0) bad.push(...problems(engine.getState()));
    });
    expect([...bad, ...problems(run.state)]).toEqual([]);
  });
});

/** Cash plus bank, rebuilt from nothing but the ledger. */
const replayed = (state: Readonly<GameState>): number => {
  let total = 0;
  for (const month of Object.values(state.finance.ledgerArchive)) {
    for (const amount of Object.values(month)) total += amount;
  }
  for (const entry of state.finance.ledger) total += entry.amount;
  return total;
};

describe('the ledger explains the money', () => {
  const rich = () => {
    const engine = startRun(data, { seed: 'books', cityId: cities[0]! });
    const state = engine.getState() as GameState;
    state.player.items.push('id_card');
    state.finance.hasBank = true;
    // Opening money goes through the ledger like any other.
    state.finance.bank = 500_000;
    state.finance.ledger.push({ hour: 0, amount: 500_000, reason: 'Opening', balance: 500_000 });
    return { engine, state };
  };

  it('replays to the balance over a full run that never touches savings', () => {
    // Without a way to reach savings, every change to cash and bank must be listed.
    let checked = 0;
    for (const seed of ['ledger-a', 'ledger-b', 'ledger-c', 'ledger-d']) {
      const { state } = playBot(data, 'greedy', cities[0]!, seed);
      const interest = JSON.stringify(state.finance).includes('Savings interest');
      if (state.finance.savings > 0 || interest) continue;
      expect(replayed(state), seed).toBe(
        state.finance.cash + state.finance.bank + state.finance.savings,
      );
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('keeps a running balance that matches each entry', () => {
    const { engine, state } = rich();
    state.player.place = 'market';
    for (const action of [
      { type: 'buy_item', item: 'phone' },
      { type: 'buy_item', item: 'bike' },
    ] as const) {
      engine.dispatch(action);
      engine.advance(2);
    }
    engine.advance(24 * 70);
    let running = state.finance.ledger[0]!.balance - state.finance.ledger[0]!.amount;
    for (const entry of state.finance.ledger) {
      running += entry.amount;
      expect(entry.balance, entry.reason).toBe(running);
    }
  });

  it('a bill paid out of savings is in the ledger', () => {
    const { engine, state } = rich();
    engine.dispatch({ type: 'save', amount: 500_000 });
    state.finance.debts.push({
      id: 99,
      kind: 'bill',
      balance: 100_000,
      apr: 0,
      minPayment: 4000,
      nextDueHour: state.hour + 1,
      missed: 0,
      label: 'Test bill',
    });
    engine.advance(2);
    expect(replayed(state)).toBe(state.finance.cash + state.finance.bank + state.finance.savings);
  });

  it('savings interest is in the ledger', () => {
    const { engine, state } = rich();
    engine.dispatch({ type: 'save', amount: 500_000 });
    for (let day = 0; day < 40; day++) {
      state.player.needs = { food: 100, sleep: 100, health: 100, hygiene: 100, calm: 100 };
      state.events.pending = null;
      engine.advance(24);
    }
    expect(state.finance.ledger.some((e) => e.reason === 'Savings interest')).toBe(true);
    expect(replayed(state)).toBe(state.finance.cash + state.finance.bank + state.finance.savings);
  });
});
