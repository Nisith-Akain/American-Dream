import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createContext } from '../src/sim/core/context.ts';
import { planRoutine } from '../src/sim/core/routine.ts';
import { RUN_HOURS } from '../src/sim/core/clock.ts';
import { deserialize, serialize } from '../src/sim/core/save.ts';
import type { EndingId, GameState, HousingId } from '../src/sim/core/types.ts';
import { ENDINGS } from '../src/sim/events/endings.ts';
import { resumeRun, startRun } from '../src/sim/index.ts';
import { scoreActions } from '../src/sim/npc/decisions.ts';
import { forgetWeakest, strength } from '../src/sim/npc/memory.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();
const CITY = Object.keys(data.cities).sort()[0]!;
const DAY = 24;

function setup(seed = 'mech') {
  const engine = startRun(data, { seed, cityId: CITY });
  const state = engine.getState() as GameState;
  return { engine, state, ctx: createContext(state, data) };
}
type Game = ReturnType<typeof setup>;

/** Lets time pass for a player who is kept fed, rested and undisturbed. */
function pass({ engine, state }: Game, hours: number): void {
  for (let i = 0; i < hours && !state.ending; i++) {
    state.player.needs = { food: 100, sleep: 100, health: 100, hygiene: 100, calm: 100 };
    state.events.pending = null;
    state.events.scheduled = [];
    engine.advance(1);
  }
}

describe('gossip', () => {
  /** Lends the player money, lets the date pass unpaid, and gives word time to travel. */
  function stiff() {
    for (const teller of data.npcs.filter((n) => n.links.length > 0)) {
      const game = setup('gossip');
      const { state } = game;
      for (const npc of Object.values(state.npcs)) npc.met = true;
      state.npcs[teller.id]!.loan = -100_00;
      state.npcs[teller.id]!.loanDueHour = state.hour;
      pass(game, 90 * DAY);
      for (const link of teller.links) {
        const heard = state.npcs[link.to]!.memories.find(
          (m) => m.kind === 'stiffed_loan' && m.fromNpc === teller.id,
        );
        if (heard)
          return { game, teller, listener: data.npcs.find((n) => n.id === link.to)!, heard };
      }
    }
    throw new Error('Nobody heard about any unpaid loan');
  }

  it('carries a stiffed loan to a friend, weaker than first hand', () => {
    const { game, teller, heard } = stiff();
    const own = game.state.npcs[teller.id]!.memories.find((m) => m.kind === 'stiffed_loan')!;
    expect(heard.source).toBe('gossip');
    expect(Math.abs(heard.weight)).toBeLessThan(Math.abs(own.weight));
  });

  it('changes what the friend decides about the player', () => {
    const { game, listener } = stiff();
    const { state, ctx } = game;
    const without = deserialize(serialize(state));
    const npc = without.npcs[listener.id]!;
    npc.memories = npc.memories.filter((m) => m.kind !== 'stiffed_loan');
    const scores = (s: GameState) =>
      Object.fromEntries(scoreActions(s, ctx, listener).map((o) => [o.action, o.score]));
    expect(scores(state)).not.toEqual(scores(without));
    expect(scores(state)['betray']).toBeGreaterThan(scores(without)['betray']!);
  });
});

describe('memory', () => {
  const { memoryHalfLifeDays: half } = data.balance.npc;
  const memory = (weight: number, floor: number, hour = 0) => ({
    kind: 'test',
    hour,
    weight,
    floor,
    source: 'direct' as const,
    fromNpc: null,
    detail: '',
  });

  it('fades, but never below its floor', () => {
    const m = memory(0.8, 0.5);
    const at = (days: number) => strength(m, days * DAY, half);
    expect(at(0)).toBeCloseTo(0.8);
    expect(at(half)).toBeLessThan(at(0));
    expect(at(10 * 365)).toBeGreaterThanOrEqual(0.4);
    expect(strength(memory(-0.3, 0), 10 * 365 * DAY, half)).toBeCloseTo(0, 5);
  });

  it('keeps an important memory for years, however much small talk follows', () => {
    const { state } = setup();
    const npc = state.npcs['mei']!;
    npc.memories = [memory(-0.9, 0.6)];
    state.hour = 5 * 365 * DAY;
    for (let i = 0; i < 100; i++) npc.memories.push(memory(0.2, 0, state.hour - i * DAY));
    forgetWeakest(state, npc, half);
    expect(npc.memories.length).toBeLessThan(101);
    expect(npc.memories.some((m) => m.weight === -0.9)).toBe(true);
  });
});

describe('eviction', () => {
  const tuning = data.balance.housing;

  /** A tenant in a studio with nothing left when the second month falls due. */
  function tenant() {
    const game = setup('evict');
    const { engine, state } = game;
    state.hour = 10;
    state.player.items.push('id_card');
    state.finance.credit = 800;
    state.finance.bank = 10_000_000;
    state.finance.hasBank = true;
    state.player.place = 'apartments';
    engine.dispatch({ type: 'rent', housing: 'studio' });
    expect(state.player.housing.id).toBe('studio');
    state.finance.bank = 0;
    return game;
  }
  const until = (game: Game, done: (s: GameState) => boolean): void => {
    for (let i = 0; i < 200 * DAY && !done(game.state); i++) {
      // No money comes in, and no bills pile up to muddy things.
      game.state.finance.bank = 0;
      game.state.finance.cash = 0;
      pass(game, 1);
    }
  };
  const payUp = ({ engine, state }: Game): void => {
    state.finance.bank = state.player.housing.owed;
    engine.dispatch({ type: 'pay_rent' });
  };

  it('runs notice, then court, then removal, each visible to the player', () => {
    const game = tenant();
    const { state } = game;
    until(game, (s) => s.player.housing.eviction !== null);
    expect(state.player.housing.eviction!.stage).toBe('notice');
    const noticed = state.hour;
    until(game, (s) => s.player.housing.eviction?.stage !== 'notice');
    expect(state.player.housing.eviction!.stage).toBe('court');
    expect(state.hour - noticed).toBeGreaterThanOrEqual(tuning.noticeDays * DAY);
    const filed = state.hour;
    until(game, (s) => s.player.housing.id === 'street');
    expect(state.hour - filed).toBeGreaterThanOrEqual(tuning.courtDays * DAY);
    expect(state.events.notices.filter((n) => n.tone === 'bad').length).toBeGreaterThanOrEqual(3);
  });

  it.each(['notice', 'court'] as const)('stops when the rent is paid at the %s stage', (stage) => {
    const game = tenant();
    until(game, (s) => s.player.housing.eviction?.stage === stage);
    payUp(game);
    expect(game.state.player.housing.eviction).toBeNull();
    expect(game.state.player.housing.id).toBe('studio');
  });
});

describe('hospital', () => {
  const { hours, secondCollapseDays } = data.balance.hospital;
  const collapse = (game: Game): void => {
    game.state.player.needs = { food: 5, sleep: 50, health: 0.01, hygiene: 50, calm: 50 };
    game.state.events.pending = null;
    game.engine.advance(1);
  };

  it('costs days and a bill, not the run', () => {
    const game = setup('ward');
    collapse(game);
    const { state } = game;
    expect(state.player.activity?.hoursLeft).toBe(hours);
    expect(hours).toBe(3 * DAY);
    expect(state.finance.debts.some((d) => d.kind === 'medical' && d.balance > 0)).toBe(true);
    pass(game, hours + 1);
    expect(state.ending).toBeNull();
    expect(state.player.activity).toBeNull();
  });

  it.each([
    [secondCollapseDays - 1, true],
    [secondCollapseDays + 1, false],
  ])('a second collapse %i days later ends the run: %s', (days, ends) => {
    const game = setup('ward');
    collapse(game);
    pass(game, days * DAY);
    collapse(game);
    pass(game, 2);
    expect(game.state.ending?.id === 'collapsed').toBe(ends);
    if (!ends) expect(game.state.ending).toBeNull();
  });
});

describe('endings', () => {
  interface Case {
    worth: number;
    housing: HousingId;
    friends?: number;
    day?: number;
    collapsed?: boolean;
    flag?: string;
  }
  const { rich, comfortable, stable, lovedAffection, lovedCount } = data.balance.endings;
  const cases: Record<EndingId, Case> = {
    rich: { worth: rich, housing: 'owned', friends: 1 },
    rich_alone: { worth: rich, housing: 'owned' },
    comfortable: { worth: comfortable, housing: 'studio' },
    stable: { worth: stable, housing: 'studio' },
    paycheck: { worth: 0, housing: 'shared_room' },
    broke_loved: { worth: 0, housing: 'street', friends: lovedCount },
    back_to_start: { worth: 0, housing: 'street' },
    collapsed: { worth: 0, housing: 'street', collapsed: true },
    killed: { worth: 0, housing: 'studio', flag: 'killed' },
    prison: { worth: 0, housing: 'street', flag: 'prison' },
    walked_away: { worth: 0, housing: 'street', day: 10 },
  };

  it.each(Object.keys(ENDINGS) as EndingId[])('%s can be reached', (id) => {
    const wanted = cases[id];
    const { engine, state } = setup();
    state.hour = (wanted.day ?? 400) * DAY;
    state.finance.bank = wanted.worth * 100;
    state.player.housing.id = wanted.housing;
    Object.values(state.npcs)
      .slice(0, wanted.friends ?? 0)
      .forEach((npc) => Object.assign(npc, { met: true, affection: lovedAffection }));
    if (wanted.collapsed) state.events.flags['final_collapse'] = 1;
    if (wanted.flag) state.events.flags[wanted.flag] = 1;
    engine.dispatch({ type: 'end_run' });
    expect(state.ending?.id).toBe(id);
  });

  it('comes by itself after five years, and then nothing more happens', () => {
    const { engine, state } = setup();
    state.hour = RUN_HOURS - 1;
    engine.advance(3);
    expect(state.ending).not.toBeNull();
    const before = serialize(state);
    engine.dispatch({ type: 'travel', place: 'bank' });
    engine.advance(100);
    expect(serialize(state)).toBe(before);
    expect(engine.getActions()).toEqual([]);
  });
});

describe('week and month mode', () => {
  /** Three weeks into a steady job, in a shared room, with savings. */
  function stable(mode: 'week' | 'day') {
    const game = setup('routine');
    const { state } = game;
    const job = data.jobs.find((j) => j.level === 1)!;
    state.hour = 30 * DAY + 6;
    state.mode = mode;
    state.player.items.push('id_card', 'phone', 'work_clothes', 'bike');
    state.finance.hasBank = true;
    state.finance.bank = 2_000_000;
    state.player.needs = { food: 70, sleep: 80, health: 90, hygiene: 80, calm: 70 };
    Object.assign(state.player.housing, {
      id: 'shared_room',
      rent: 50_000,
      periodDays: 30,
      nextDueHour: state.hour + 40 * DAY,
      leaseEndsHour: state.hour + 90 * DAY,
    });
    state.player.job = {
      id: job.id,
      startedHour: 0,
      hourlyWage: 2000,
      performance: 70,
      warnings: 0,
      daysWorked: 20,
      lastShiftDay: 29,
      unpaidGross: 0,
      lastRaiseHour: state.hour,
    };
    return game;
  }

  it('plays a day exactly as choosing the same actions by hand would', () => {
    const auto = stable('week');
    const hand = stable('day');
    for (let hour = 0; hour < 3 * DAY; hour++) {
      auto.engine.advance(1);
      for (let i = 0; i < 8 && !hand.state.player.activity && !hand.state.events.pending; i++) {
        const action = planRoutine(hand.state, hand.ctx);
        if (!action) break;
        hand.engine.dispatch(action);
      }
      hand.engine.advance(1);
      if (auto.state.events.pending) break;
    }
    expect(auto.state.hour - 30 * DAY).toBeGreaterThan(20);
    expect({ ...auto.state, mode: 'day' }).toEqual(hand.state);
  });

  it('only pacing code looks at the mode', () => {
    const root = new URL('../src/sim/', import.meta.url);
    // Each of these decides when to hand control back, or which routine to run.
    const pacing = [
      'core/engine.ts',
      'core/context.ts',
      'core/timeSystem.ts',
      'core/facts.ts',
      'core/status.ts',
      'needs/needsSystem.ts',
    ];
    const offenders = (readdirSync(root, { recursive: true }) as string[])
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => !pacing.includes(file))
      .filter((file) => /\.mode\b\s*[!=]==/.test(readFileSync(new URL(file, root), 'utf8')));
    expect(offenders).toEqual([]);
    // In the needs system it may only ever lead to handing control back.
    const needs = readFileSync(new URL('needs/needsSystem.ts', root), 'utf8');
    for (const line of needs.split('\n').filter((l) => /\.mode\b/.test(l))) {
      expect(line).toContain('ctx.crisis');
    }
  });

  it('gives no event a condition that depends on the mode', () => {
    const conditions = data.events.flatMap((e) => [
      ...e.conditions,
      ...e.choices.flatMap((c) => c.conditions),
    ]);
    expect(conditions.filter(([fact]) => fact === 'mode')).toEqual([]);
  });

  it('cannot be entered to get out of a crisis', () => {
    const { engine, state } = setup();
    engine.dispatch({ type: 'set_mode', mode: 'month' });
    engine.dispatch({ type: 'set_mode', mode: 'week' });
    expect(state.mode).toBe('day');
  });

  it('resumes from a save in the same mode', () => {
    const { state } = stable('week');
    expect(resumeRun(data, deserialize(serialize(state))).getState().mode).toBe('week');
  });
});
