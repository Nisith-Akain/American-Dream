import { expect, it } from 'vitest';
import { loadGameData } from '../data/load.ts';
import type { GameState } from '../sim/core/types.ts';
import { startRun } from '../sim/index.ts';
import { quickOptions } from './quick.ts';

const data = loadGameData();
const start = () => startRun(data, { seed: 'quick', cityId: 'phoenix' });

it('never suggests more than two things, or anything that is not possible', () => {
  const engine = start();
  for (const place of ['park', 'diner', 'shelter', 'library', 'offices'] as const) {
    engine.dispatch({ type: 'travel', place });
    const quick = quickOptions(engine.getState(), engine.getActions(), place, 'bank');
    expect(quick.options.length + Number(quick.goal)).toBeLessThanOrEqual(2);
    expect(quick.options.every((o) => o.enabled)).toBe(true);
    expect(quick.options.some((o) => o.group === 'crime')).toBe(false);
  }
});
it('puts food first for a hungry player and a bed for a tired one', () => {
  const engine = start();
  const state = engine.getState() as GameState;
  const make = (type: 'eat' | 'sleep' | 'wait') =>
    ({
      ...{ label: type, hours: 1, cost: 0, enabled: true, group: 'life' as const },
      action:
        type === 'eat'
          ? { type, meal: 'home' as const }
          : type === 'sleep'
            ? { type, where: 'rough' as const }
            : { type, hours: 1 },
    }) as const;
  const all = [make('wait'), make('sleep'), make('eat')];
  Object.assign(state.player.needs, { food: 20, sleep: 90 });
  expect(quickOptions(state, all, 'park', null).options[0]!.label).toBe('eat');
  Object.assign(state.player.needs, { food: 90, sleep: 10 });
  expect(quickOptions(state, all, 'park', null).options[0]!.label).toBe('sleep');
});
