import { describe, expect, it } from 'vitest';
import { loadGameDataFromDisk } from '../../../tools/loadData.ts';
import { startRun } from '../index.ts';
import type { GameState } from './types.ts';

const data = loadGameDataFromDisk();

function run(hour: number) {
  const engine = startRun(data, { seed: 'wait', cityId: 'detroit' });
  const state = engine.getState() as GameState;
  state.hour = hour;
  Object.assign(state.player.needs, { food: 90, sleep: 90, health: 90 });
  const waits = () => engine.getActions().filter((a) => a.action.type === 'wait');
  return { engine, state, waits };
}

describe('waiting', () => {
  it('offers the next moment that matters where you are, after "wait an hour"', () => {
    const { engine, waits } = run(34); // 10 am
    engine.dispatch({ type: 'travel', place: 'shelter' });
    expect(waits().map((a) => a.label)).toEqual(['Wait an hour', 'Wait until 5 pm']);
  });

  it('offers your own shift start', () => {
    const { state, waits } = run(34);
    state.player.job = {
      id: 'dishwasher',
      startedHour: 0,
      hourlyWage: 1500,
      performance: 60,
      warnings: 0,
      daysWorked: 0,
      lastShiftDay: -1,
      unpaidGross: 0,
      lastRaiseHour: 0,
    };
    expect(waits().at(-1)!.label).toBe('Wait until 2 pm');
  });

  it('counts a second press while already waiting instead of dropping it', () => {
    const { engine, state } = run(34);
    engine.dispatch({ type: 'wait', hours: 1 });
    engine.dispatch({ type: 'wait', hours: 1 });
    engine.advance(2);
    expect(state.hour).toBe(36);
    expect(state.player.activity).toBeNull();
  });

  it('stops when a need turns dangerous', () => {
    const { engine, state } = run(34);
    state.player.needs.food = 25;
    engine.dispatch({ type: 'wait', hours: 12 });
    while (state.player.activity) engine.advance(1);
    expect(state.player.activity).toBeNull();
    expect(state.hour).toBeLessThan(46);
    expect(state.player.needs.food).toBeGreaterThan(15);
  });
});
