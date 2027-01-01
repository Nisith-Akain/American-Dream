import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data/load.ts';
import type { GameState } from '../src/sim/core/types.ts';
import { startRun } from '../src/sim/index.ts';
import { interviewWins } from '../src/sim/work/workSystem.ts';

const data = loadGameData();
const job = data.jobs.find((one) => one.id === 'dishwasher')!;
/** One interview, with the rounds won, or left to chance as the bots do. */
function interview(seed: string, score?: number): boolean {
  const engine = startRun(data, { seed, cityId: 'phoenix' });
  const state = engine.getState() as GameState;
  Object.assign(state.player.needs, { food: 90, sleep: 90, hygiene: 90, health: 90 });
  state.hour = 34;
  state.player.items.push('phone', 'id_card', 'work_clothes');
  engine.dispatch({ type: 'travel', place: job.place });
  engine.dispatch({ type: 'apply', job: job.id, ...(score === undefined ? {} : { score }) });
  expect(state.player.activity?.label).toBe('Interview');
  engine.advance(state.player.activity!.hoursLeft);
  return state.player.job?.id === job.id;
}
const seeds = Array.from({ length: 25 }, (_, i) => `i${i}`);

describe('an interview that is played', () => {
  it('is decided by how it went, never by luck', () => {
    for (const seed of seeds) {
      expect(interview(seed, 3), seed).toBe(true);
      expect(interview(seed, 0), seed).toBe(false);
    }
  });
  it('is still a matter of chance for whoever does not play it', () => {
    const hired = seeds.filter((seed) => interview(seed)).length;
    expect(hired).toBeGreaterThan(0);
    expect(hired).toBeLessThan(seeds.length);
  });
  it('asks less of people who suit the job', () => {
    expect([0.9, 0.4, 0.05].map(interviewWins)).toEqual([1, 2, 3]);
  });
});
