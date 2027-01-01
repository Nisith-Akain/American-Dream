import { describe, expect, it } from 'vitest';
import { createRng } from '../src/sim/core/rng.ts';
import { liquid } from '../src/sim/core/status.ts';
import type { GameState, TalkTopic } from '../src/sim/core/types.ts';
import { startRun } from '../src/sim/index.ts';
import { npcPlace } from '../src/sim/npc/npcSystem.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();
const CITY = Object.keys(data.cities).sort()[0]!;
const DAY = 24;

function setup(seed: string) {
  const engine = startRun(data, { seed, cityId: CITY });
  const state = engine.getState() as GameState;
  state.hour = 10;
  state.player.items.push('id_card', 'phone');
  state.finance.hasBank = true;
  state.finance.bank = 5_000_000;
  return { engine, state };
}
type Game = ReturnType<typeof setup>;

const keepWell = (state: GameState): void => {
  state.player.needs = { food: 70, sleep: 90, health: 100, hygiene: 90, calm: 80 };
  state.events.pending = null;
  state.events.scheduled = [];
};
function pass({ engine, state }: Game, hours: number): void {
  for (let i = 0; i < hours; i++) {
    keepWell(state);
    engine.advance(1);
  }
}

// -------------------------------------------------------------------- romance

const sweethearts = data.npcs.filter((n) => n.romance).map((n) => n.id);

const seeing = (state: GameState) =>
  Object.entries(state.npcs).filter(([, n]) => n.romance === 'dating' || n.romance === 'partner');

/** Says something to someone at a time and place where they can be found. */
function talk({ engine, state }: Game, id: string, topic: TalkTopic): void {
  const def = data.npcs.find((n) => n.id === id)!;
  for (let i = 0; i < 48; i++) {
    const place = npcPlace(def, state.hour);
    const hour = state.hour % DAY;
    if (place !== null && hour >= 11 && hour <= 21) break;
    state.hour++;
  }
  keepWell(state);
  state.player.activity = null;
  state.player.place = npcPlace(def, state.hour) ?? state.player.place;
  engine.dispatch({ type: 'talk', npc: id, topic });
  state.player.activity = null;
}

const smitten = (state: GameState): void => {
  for (const id of sweethearts) {
    Object.assign(state.npcs[id]!, { met: true, affection: 95, trust: 95, mood: 90 });
  }
};

describe('one relationship at a time', () => {
  it('has at least two people who can be romanced, or this proves nothing', () => {
    expect(sweethearts.length).toBeGreaterThanOrEqual(2);
  });

  it('never has two, however the flirting and dating are ordered', () => {
    let together = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const game = setup(`romance-${seed}`);
      const { state } = game;
      state.player.housing.id = 'studio';
      const rng = createRng({ rngState: seed * 131 });
      for (let step = 0; step < 150; step++) {
        smitten(state);
        const topic = rng.pick(['flirt', 'date', 'date', 'commit', 'break_up', 'chat'] as const);
        if (topic === 'break_up' && !rng.chance(0.1)) continue;
        talk(game, rng.pick(sweethearts), topic);
        state.hour += rng.int(1, 6) * DAY;
        const now = seeing(state);
        expect(now.length, `seed ${seed} step ${step}`).toBeLessThanOrEqual(1);
        if (now.length === 1) {
          together++;
          const others = sweethearts.filter((id) => id !== now[0]![0]);
          for (const id of others) expect(state.npcs[id]!.romance).not.toBe('interest');
        }
      }
    }
    expect(together).toBeGreaterThan(0);
  });

  /** Interest in both, then dates with the first until it is official. */
  function courtBoth() {
    const game = setup('two-timing');
    const [first, second] = sweethearts as [string, string];
    const { state } = game;
    for (const id of [first, second]) {
      for (let i = 0; i < 40 && state.npcs[id]!.romance !== 'interest'; i++) {
        smitten(state);
        talk(game, id, 'flirt');
        state.hour += 11 * DAY;
      }
    }
    expect([state.npcs[first]!.romance, state.npcs[second]!.romance]).toEqual([
      'interest',
      'interest',
    ]);
    for (let i = 0; i < 40 && state.npcs[first]!.romance !== 'dating'; i++) {
      smitten(state);
      talk(game, first, 'date');
      state.hour += 5 * DAY;
    }
    expect(state.npcs[first]!.romance).toBe('dating');
    return { game, first, second };
  }

  it('ends the other flirtation once one gets serious, and will not start another', () => {
    const { game, second } = courtBoth();
    const npc = game.state.npcs[second]!;
    expect(npc.romance).toBe('none');
    smitten(game.state);
    game.state.hour += 30 * DAY;
    talk(game, second, 'flirt');
    expect(npc.romance).toBe('none');
  });

  it('moves in only the person being dated, and stops sharing rent after a breakup', () => {
    const { game, first, second } = courtBoth();
    const { state } = game;
    state.player.housing.id = 'studio';
    for (let i = 0; i < 40 && state.npcs[first]!.romance !== 'partner'; i++) {
      smitten(state);
      talk(game, first, 'commit');
      state.hour += 31 * DAY;
    }
    expect(state.npcs[first]!.romance).toBe('partner');
    expect(state.player.housing.partnerShares).toBe(true);
    smitten(state);
    talk(game, second, 'commit');
    expect(state.npcs[second]!.romance).toBe('none');
    talk(game, first, 'break_up');
    expect(state.npcs[first]!.romance).toBe('ended');
    expect(state.player.housing.partnerShares).toBe(false);
    talk(game, first, 'flirt');
    expect(state.npcs[first]!.romance).toBe('ended');
  });
});

// ------------------------------------------------------------------- business

const { businessFailWeeks, business: kinds } = data.balance;

function owner(seed = 'shop') {
  const game = setup(seed);
  const { engine, state } = game;
  state.player.skills.labor = 80;
  state.player.place = 'bank';
  engine.dispatch({ type: 'start_business', kind: 'cleaning' });
  expect(state.player.business?.kind).toBe('cleaning');
  pass(game, 5);
  return game;
}
const untilClosed = (game: Game): number => {
  let weeks = 0;
  while (game.state.player.business && weeks < 40) {
    pass(game, 7 * DAY);
    weeks++;
  }
  return weeks;
};
const hireable = data.npcs.find((n) => n.canHire)!.id;
const hire = ({ engine, state }: Game): void => {
  Object.assign(state.npcs[hireable]!, { met: true, trust: 90 });
  engine.dispatch({ type: 'hire', npc: hireable });
  expect(state.player.business!.employeeNpc).toBe(hireable);
};

describe('a business that loses money', () => {
  it('warns, then folds after the set number of losing weeks and pays a little back', () => {
    const game = owner();
    const { state } = game;
    const invested = state.player.business!.invested;
    expect(untilClosed(game)).toBe(businessFailWeeks);
    expect(state.events.notices.some((n) => n.text.includes('Four more'))).toBe(true);
    const back = state.finance.ledger.filter((e) => e.reason.startsWith('Sold off'));
    expect(back).toHaveLength(1);
    expect(back[0]!.amount).toBeGreaterThan(0);
    expect(back[0]!.amount).toBeLessThan(invested / 2);
    expect(state.mode).toBe('day');
  });

  it('cannot push money below zero, only into debt', () => {
    const game = owner();
    const { state } = game;
    state.finance.bank = 100;
    state.finance.cash = 0;
    untilClosed(game);
    expect(
      Math.min(state.finance.cash, state.finance.bank, state.finance.savings),
    ).toBeGreaterThanOrEqual(0);
    expect(state.finance.debts.some((d) => d.kind === 'bill')).toBe(true);
  });

  it('gives a fresh start only for a fresh startup cost', () => {
    const game = owner();
    const { engine, state } = game;
    pass(game, (businessFailWeeks - 1) * 7 * DAY);
    expect(state.player.business!.losingWeeks).toBeGreaterThan(0);
    engine.dispatch({ type: 'close_business' });
    const before = liquid(state);
    state.player.place = 'bank';
    state.hour = state.hour - (state.hour % DAY) + DAY + 10;
    engine.dispatch({ type: 'start_business', kind: 'cleaning' });
    expect(state.player.business!.losingWeeks).toBe(0);
    expect(before - liquid(state)).toBeGreaterThanOrEqual(kinds.cleaning.startup * 100);
  });

  it('lets the employee go, who remembers it', () => {
    const game = owner();
    hire(game);
    game.engine.dispatch({ type: 'close_business' });
    const npc = game.state.npcs[hireable]!;
    expect(npc.employed).toBe(false);
    expect(npc.memories.map((m) => m.kind)).toContain('fired');
  });

  it('leaves nothing running when it folds in the middle of a working day', () => {
    const game = owner();
    const { engine, state } = game;
    state.player.business!.losingWeeks = businessFailWeeks - 1;
    state.player.business!.weekRevenue = 0;
    // Sunday evening, still out working as the books close at midnight.
    state.hour = 13 * DAY + 17;
    keepWell(state);
    engine.dispatch({ type: 'run_business' });
    expect(state.player.activity?.type).toBe('business');
    state.player.activity!.hoursLeft = 12;
    state.player.business!.weekRevenue = -10_000_00;
    pass(game, 8);
    expect(state.player.business).toBeNull();
    expect(state.player.activity).toBeNull();
  });
});

describe('a business as a money machine', () => {
  it('earns nothing for the owner while nobody works there', () => {
    const game = owner();
    const before = liquid(game.state);
    pass(game, 4 * 7 * DAY);
    expect(liquid(game.state)).toBeLessThan(before);
  });

  it('does not buy more trust by closing and rehiring', () => {
    const game = owner();
    const { engine, state } = game;
    hire(game);
    const once = state.npcs[hireable]!.trust - 90;
    for (let i = 0; i < 3; i++) {
      engine.dispatch({ type: 'close_business' });
      state.player.place = 'bank';
      state.npcs[hireable]!.trust = 50;
      pass(game, DAY);
      state.player.place = 'bank';
      engine.dispatch({ type: 'start_business', kind: 'cleaning' });
      pass(game, 5);
      engine.dispatch({ type: 'hire', npc: hireable });
    }
    expect(once).toBeGreaterThan(0);
    // Being let go and taken back should not be worth as much as the first offer.
    expect(state.npcs[hireable]!.trust).toBeLessThan(55);
  });
});
