import { describe, expect, it } from 'vitest';
import { loadGameDataFromDisk } from '../tools/loadData.ts';
import { createContext } from '../src/sim/core/context.ts';
import { RUN_HOURS } from '../src/sim/core/clock.ts';
import { netWorth } from '../src/sim/core/prices.ts';
import { deserialize } from '../src/sim/core/save.ts';
import { modeBlocked } from '../src/sim/core/status.ts';
import type { Engine, GameState, Phase } from '../src/sim/core/types.ts';
import { economySystem } from '../src/sim/economy/economySystem.ts';
import { influenceOf, weeklyProfit } from '../src/sim/economy/empireSystem.ts';
import { canPlayOn, playOn } from '../src/sim/events/endings.ts';
import { startRun } from '../src/sim/index.ts';

const data = loadGameDataFromDisk();

/** Someone who has made it: money in the bank, good credit, a home. */
function rich(dollars = 2_000_000, seed = 'rich'): { engine: Engine; state: GameState } {
  const engine = startRun(data, { seed, cityId: 'phoenix' });
  const state = engine.getState() as GameState;
  state.hour = 24 * 200 + 10;
  state.finance.hasBank = true;
  state.finance.bank = dollars * 100;
  state.finance.credit = 760;
  state.player.items.push('id_card', 'phone');
  return { engine, state };
}
/** Lets days pass with every need met and nothing asking for an answer. */
function pass(engine: Engine, state: GameState, days: number, each?: () => void): void {
  for (let day = 0; day < days; day++) {
    for (const need of ['food', 'sleep', 'health', 'hygiene', 'calm'] as const) {
      state.player.needs[need] = 90;
    }
    engine.advance(24);
    state.events.pending = null;
    state.events.scheduled = [];
    state.scene = null;
    state.player.activity = null;
    each?.();
  }
}

describe('stores', () => {
  it('stay out of sight and out of reach for someone with little', () => {
    const { engine, state } = rich(300);
    expect(engine.getActions().some((o) => o.group === 'empire')).toBe(false);
    engine.dispatch({ type: 'buy_store', store: 'cafe', down: 30 });
    expect(state.player.stores).toEqual({});
    expect(state.finance.bank).toBe(30_000);
  });

  it('cost what they are worth: buying one changes what is owned, not how much', () => {
    for (const down of [30, 100] as const) {
      const { engine, state } = rich();
      const before = netWorth(state);
      engine.dispatch({ type: 'buy_store', store: 'cafe', down });
      expect(state.player.stores['cafe']).toMatchObject({ price: 'fair', pay: 'fair' });
      expect(netWorth(state)).toBe(before);
      expect(state.finance.debts.length).toBe(down === 30 ? 1 : 0);
      engine.dispatch({ type: 'buy_store', store: 'cafe', down });
      expect(netWorth(state)).toBe(before);
    }
  });

  it('pay every Monday, and count as an income', () => {
    const { engine, state } = rich();
    engine.dispatch({ type: 'buy_store', store: 'market', down: 100 });
    pass(engine, state, 15);
    const paid = state.finance.ledger.filter((entry) => entry.reason === 'Your store, this week');
    expect(paid.length).toBe(2);
    expect(paid.every((entry) => entry.amount > 0)).toBe(true);
    expect(state.player.stores['market']!.lastProfit).toBe(paid[1]!.amount);
    // The owner of a store does not need a job to live week by week.
    state.player.housing.id = 'studio';
    expect(modeBlocked(state, data, 'week')).toBeNull();
  });

  it('earn less in a slump, except the one that lives off it', () => {
    const { state } = rich();
    const policy = { price: 'fair', pay: 'fair', standing: 50, renovated: 0 } as const;
    const week = (id: string, phase: Phase): number => {
      state.economy.phase = phase;
      return weeklyProfit(
        state,
        data,
        data.stores.find((s) => s.id === id)!,
        policy,
      );
    };
    for (const { id } of data.stores) {
      expect(week(id, 'normal'), id).toBeGreaterThan(0);
      if (id === 'loan_counter') {
        expect(week(id, 'recession')).toBeGreaterThan(week(id, 'normal'));
      } else expect(week(id, 'recession'), id).toBeLessThan(week(id, 'normal'));
    }
    expect(week('restaurant', 'recession')).toBeLessThan(0);
  });

  it('answer to how they are run', () => {
    const run = (price: 'low' | 'high', pay: 'low' | 'good'): GameState => {
      const { engine, state } = rich();
      engine.dispatch({ type: 'buy_store', store: 'market', down: 100 });
      engine.dispatch({ type: 'set_store', store: 'market', price, pay });
      pass(engine, state, 200);
      return state;
    };
    const kind = run('low', 'good');
    const hard = run('high', 'low');
    expect(kind.player.stores['market']!.standing).toBeGreaterThan(60);
    expect(hard.player.stores['market']!.standing).toBeLessThan(40);
    expect(kind.player.reputation).toBeGreaterThan(hard.player.reputation + 5);
  });

  it('are taken by the bank when the loan goes unpaid', () => {
    const { engine, state } = rich();
    engine.dispatch({ type: 'buy_store', store: 'hotel', down: 30 });
    pass(engine, state, 200, () => {
      state.finance.bank = 0;
      state.finance.savings = 0;
    });
    expect(state.player.stores).toEqual({});
    expect(state.finance.debts.some((d) => d.kind === 'store')).toBe(false);
  });

  it('settle the loan when they are sold', () => {
    const { engine, state } = rich();
    const before = netWorth(state);
    engine.dispatch({ type: 'buy_store', store: 'gym', down: 30 });
    const { value } = state.player.stores['gym']!;
    engine.dispatch({ type: 'sell_store', store: 'gym' });
    expect(state.finance.debts).toEqual([]);
    // Only the fee is lost.
    expect(before - netWorth(state)).toBe(Math.round(value * data.balance.empire.saleFee));
  });

  it('sell to their owner at cost', () => {
    const { engine, state } = rich();
    const good = data.goods.find((g) => (g.places as string[]).includes('mall'))!;
    engine.dispatch({ type: 'travel', place: 'mall' });
    const cost = (): number =>
      engine.getActions().find((o) => o.action.type === 'buy' && o.action.good === good.id)!.cost;
    const full = cost();
    state.finance.bank = 500_000_000;
    engine.dispatch({ type: 'buy_store', store: 'mall', down: 100 });
    expect(cost()).toBe(Math.round(full / 2));
  });
});

describe('influence on the city', () => {
  /** Runs two years of the same city with and without the player's push. */
  const years = (push: (engine: Engine, state: GameState) => void, seed: string): GameState => {
    const { engine, state } = rich(50_000_000, seed);
    pass(engine, state, 365, () => push(engine, state));
    return state;
  };
  const nothing = (): void => undefined;

  it('is nothing at all without stores or projects', () => {
    const { state } = rich();
    expect(influenceOf(state, data)).toEqual({ prices: 0, wages: 0, rents: 0, confidence: 0 });
  });

  it('moves rents and wages, and is in the news', () => {
    const still = years(nothing, 'push');
    const flats = years((engine) => {
      engine.dispatch({ type: 'fund_project', project: 'housing' });
      engine.dispatch({ type: 'fund_project', project: 'wage_raise' });
    }, 'push');
    expect(flats.economy.rentIndex).toBeLessThan(still.economy.rentIndex * 0.96);
    expect(flats.economy.wageIndex).toBeGreaterThan(still.economy.wageIndex * 1.03);
    expect(flats.events.notices.some((n) => n.text.startsWith('News: Sam'))).toBe(true);
  });

  it('of someone who owns many stores shows in what everything costs', () => {
    const owner = (price: 'low' | 'high') =>
      years((engine, state) => {
        for (const { id } of data.stores) {
          if (!state.player.stores[id]) {
            engine.dispatch({ type: 'buy_store', store: id, down: 100 });
          }
          engine.dispatch({ type: 'set_store', store: id, price, pay: 'fair' });
        }
      }, 'prices');
    const ratio = owner('high').economy.priceIndex / owner('low').economy.priceIndex;
    expect(ratio).toBeGreaterThan(1.08);
    expect(ratio).toBeLessThan(1.3);
  });

  it('can end a recession sooner, or bring one on', () => {
    // Two years, month by month: getting back to normal alone takes at least eight months.
    const badMonths = (project: string | null, start: Phase): number => {
      let bad = 0;
      for (let i = 0; i < 200; i++) {
        const { state } = rich(1000, `phase${i}`);
        state.economy.phase = start;
        if (project) state.economy.projects[project] = 24;
        const ctx = createContext(state, data);
        for (let month = 0; month < 24; month++) {
          economySystem.onMonth!(state, ctx);
          if (['slowdown', 'recession'].includes(state.economy.phase)) bad++;
        }
      }
      return bad;
    };
    expect(badMonths('small_loans', 'recession')).toBeLessThan(badMonths(null, 'recession') * 0.85);
    expect(badMonths('gloom', 'normal')).toBeGreaterThan(badMonths(null, 'normal') * 1.5);
  });

  it('runs out, and only so much can be done at once', () => {
    const { engine, state } = rich();
    for (const { id } of data.projects) engine.dispatch({ type: 'fund_project', project: id });
    expect(Object.keys(state.economy.projects).length).toBe(data.balance.empire.mostProjects);
    pass(engine, state, 400);
    expect(state.economy.projects).toEqual({});
  });
});

describe('cars for the rich', () => {
  it('fill a garage, once there is a home for it', () => {
    const { engine, state } = rich(9_000_000);
    const buy = (car: string): void => {
      engine.dispatch({ type: 'travel', place: 'car_lot' });
      engine.dispatch({ type: 'buy_car', car });
      state.player.activity = null;
    };
    buy('sedan');
    buy('hypercar');
    expect(state.player.car?.id).toBe('sedan');
    state.player.housing.id = 'owned';
    buy('hypercar');
    expect(state.player.car?.id).toBe('hypercar');
    expect(state.player.garage.map((c) => c.id)).toEqual(['sedan']);
    engine.dispatch({ type: 'switch_car', index: 0 });
    expect(state.player.car?.id).toBe('sedan');
    expect(state.player.garage.map((c) => c.id)).toEqual(['hypercar']);
    engine.dispatch({ type: 'sell_car' });
    expect(state.player.car?.id).toBe('hypercar');
    expect(state.player.garage).toEqual([]);
  });

  it('are never left at a curb for someone to steal', () => {
    for (let i = 0; i < 60; i++) {
      const { engine, state } = rich(0, `thief${i}`);
      engine.dispatch({ type: 'steal_car' });
      const def = data.cars.find((c) => c.id === state.player.car?.id);
      expect(def?.prestige).toBeUndefined();
      engine.dispatch({ type: 'steal_car', car: 'hypercar' });
      expect(state.player.car?.id).not.toBe('hypercar');
    }
  });
});

describe('after five years', () => {
  it('a run can go on, and can still be ended', () => {
    const { engine, state } = rich();
    state.hour = RUN_HOURS - 1;
    engine.advance(1);
    expect(state.ending?.id).toBe('rich_alone');
    expect(canPlayOn(state)).toBe(true);
    playOn(state);
    pass(engine, state, 40);
    expect(state.ending).toBeNull();
    expect(state.hour).toBeGreaterThan(RUN_HOURS + 24 * 39);
    engine.dispatch({ type: 'end_run' });
    expect(state.ending).not.toBeNull();
  });

  it('is not offered to someone who died or walked away', () => {
    const { engine, state } = rich();
    engine.dispatch({ type: 'end_run' });
    expect(canPlayOn(state)).toBe(false);
  });
});

it('a save from before stores existed still opens', () => {
  const { state } = rich();
  const old = JSON.parse(JSON.stringify(state)) as Record<string, Record<string, unknown>>;
  delete old['player']!['stores'];
  delete old['player']!['garage'];
  delete old['economy']!['projects'];
  const opened = deserialize(JSON.stringify({ ...old, version: 6 }));
  expect(opened.player.stores).toEqual({});
  expect(opened.player.garage).toEqual([]);
  expect(opened.economy.projects).toEqual({});
});
