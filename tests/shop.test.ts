import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data/load.ts';
import { createContext } from '../src/sim/core/context.ts';
import { createGame } from '../src/sim/core/newGame.ts';
import { migrate } from '../src/sim/core/save.ts';
import type { GameState, PlaceId } from '../src/sim/core/types.ts';
import { resumeRun } from '../src/sim/index.ts';
import { comfortOf } from '../src/sim/life/shopSystem.ts';

const data = loadGameData();
function at(place: PlaceId, cash: number): GameState {
  const state = createGame(data, { cityId: 'detroit', seed: 'shop' });
  state.hour = 36;
  state.player.place = place;
  state.finance.cash = cash;
  return state;
}

describe('shopping', () => {
  it('sells everything on the shelves to someone with money and a home', () => {
    const state = at('mall', 1e8);
    state.player.housing.id = 'studio';
    const engine = resumeRun(data, state);
    const shelves = engine.getActions().filter((o) => o.action.type === 'buy');
    expect(shelves.length).toBeGreaterThan(60);
    for (const option of shelves) {
      expect(option.enabled, option.label).toBe(true);
      const before = state.finance.cash;
      engine.dispatch(option.action);
      expect(before - state.finance.cash, option.label).toBe(option.cost);
    }
    expect(state.hour).toBe(36);
  });

  it('refuses without the money, away from the shop, or with nowhere to put it', () => {
    const poor = at('mall', 100);
    resumeRun(data, poor).dispatch({ type: 'buy', good: 'laptop' });
    const far = at('park', 1e7);
    resumeRun(data, far).dispatch({ type: 'buy', good: 'laptop' });
    const outside = at('mall', 1e7);
    resumeRun(data, outside).dispatch({ type: 'buy', good: 'sofa' });
    for (const state of [poor, far, outside]) expect(state.player.things).toEqual({});
    expect(outside.finance.cash).toBe(1e7);
  });

  it('gives less for each treat of the day, and never pays to buy and sell', () => {
    const state = at('mall', 1e7);
    state.player.needs.calm = 10;
    const engine = resumeRun(data, state);
    const gains = [1, 2, 3].map(() => {
      const before = state.player.needs.calm;
      engine.dispatch({ type: 'buy', good: 'novel' });
      return state.player.needs.calm - before;
    });
    expect(gains[1]!).toBeLessThan(gains[0]!);
    expect(gains[2]!).toBeLessThan(gains[1]!);
    expect(state.player.things).toEqual({ novel: 3 });

    state.player.place = 'loan_shop';
    for (let i = 0; i < 4; i++) engine.dispatch({ type: 'sell_thing', good: 'novel' });
    expect(state.player.things).toEqual({});
    expect(state.finance.cash).toBeLessThan(1e7);
  });

  it('caps what owning things does, and leaves furniture out without a home', () => {
    const state = at('home', 0);
    const ctx = createContext(state, data);
    for (const good of data.goods) if (good.comfort) state.player.things[good.id] = 5;
    state.player.housing.id = 'studio';
    expect(comfortOf(state, ctx)).toBeLessThanOrEqual(2.5);
    state.player.things = { sofa: 1 };
    expect(comfortOf(state, ctx)).toBeGreaterThan(0);
    state.player.housing.id = 'street';
    expect(comfortOf(state, ctx)).toBe(0);
  });

  it('opens a save from before there were things to own', () => {
    const old = structuredClone(at('mall', 0)) as unknown as { version: number; player: object };
    old.version = 4;
    old.player = Object.fromEntries(Object.entries(old.player).filter(([key]) => key !== 'things'));
    expect(migrate(old).player.things).toEqual({});
  });
});
