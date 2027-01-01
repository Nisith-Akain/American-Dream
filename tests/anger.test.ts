import { expect, it } from 'vitest';
import { loadGameData } from '../src/data/load.ts';
import type { Action, GameState } from '../src/sim/core/types.ts';
import { startRun } from '../src/sim/index.ts';

const data = loadGameData();
function steal(action: Action, place: 'market' | 'park', seeds: number) {
  const seen = { caught: 0, menus: 0, by: new Set<number>(), trust: [] as number[] };
  for (let i = 0; i < seeds; i++) {
    const engine = startRun(data, { seed: `t${i}`, cityId: 'phoenix' });
    const state = engine.getState() as GameState;
    state.hour = 34;
    engine.dispatch({ type: 'travel', place });
    engine.dispatch(action);
    seen.menus += Number(state.scene?.kind === 'fight');
    if (!state.player.lastDone['caught_count']) continue;
    seen.caught++;
    seen.by.add(state.player.lastDone['caught_by']!);
    seen.trust.push(state.known[7]?.trust ?? 50);
  }
  return seen;
}

it('sends whoever was robbed after the player, on the street and not in a menu', () => {
  const seen = steal({ type: 'pickpocket', who: 7, live: true }, 'park', 60);
  expect(seen.caught).toBeGreaterThan(8);
  expect(seen.menus).toBe(0);
  expect([...seen.by]).toEqual([7]);
  expect(Math.max(...seen.trust)).toBeLessThan(30);
});
it('sends the shopkeeper after a shoplifter', () => {
  const seen = steal({ type: 'shoplift', live: true }, 'market', 80);
  expect(seen.caught).toBeGreaterThan(2);
  expect([...seen.by]).toEqual([-1]);
});
it('leaves the game of the bots as it was', () => {
  expect(steal({ type: 'pickpocket', who: 7 }, 'park', 60)).toMatchObject({ caught: 0 });
  expect(steal({ type: 'shoplift' }, 'market', 40)).toMatchObject({ caught: 0 });
});
