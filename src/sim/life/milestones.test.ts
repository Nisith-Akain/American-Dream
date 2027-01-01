import { describe, expect, it } from 'vitest';
import { loadGameDataFromDisk } from '../../../tools/loadData.ts';
import type { GameState } from '../core/types.ts';
import { startRun } from '../index.ts';
import { MILESTONES } from './milestones.ts';

const data = loadGameDataFromDisk();

function run() {
  const engine = startRun(data, { seed: 'milestones', cityId: 'detroit' });
  return { engine, state: engine.getState() as GameState };
}
const pass = (engine: ReturnType<typeof run>['engine']): void => {
  engine.dispatch({ type: 'wait', hours: 1 });
  engine.advance(1);
};

describe('milestones', () => {
  it('marks each good moment once, with a word about it', () => {
    const { engine, state } = run();
    state.finance.incomeByDay[0] = 500;
    pass(engine);
    pass(engine);
    expect(state.events.milestones!.map((m) => m.id)).toEqual(['first_dollar']);
    expect(state.events.notices.filter((n) => n.text.startsWith('First dollar'))).toHaveLength(1);
  });

  it('fills in an older run quietly', () => {
    const { engine, state } = run();
    state.hour = 400;
    state.player.items.push('id_card');
    pass(engine);
    expect(state.events.milestones!.map((m) => m.id)).toContain('papers');
    expect(state.events.notices.some((n) => n.text.startsWith('On paper'))).toBe(false);
  });

  it('has its own id for each', () => {
    expect(new Set(MILESTONES.map((m) => m.id)).size).toBe(MILESTONES.length);
  });

  it('makes the very first try at paid work a sure thing', () => {
    const { engine, state } = run();
    state.hour = 29; // 5 am on the second day
    engine.dispatch({ type: 'travel', place: 'labor_office' });
    const offer = engine.getActions().find((a) => a.action.type === 'gig')!;
    expect(offer.hint).not.toContain('chance');
    engine.dispatch(offer.action);
    expect(state.player.activity?.type).toBe('gig');
  });
});
