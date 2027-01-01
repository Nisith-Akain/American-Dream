import { describe, expect, it } from 'vitest';
import { startRun } from '../sim/index.ts';
import type { GameState } from '../sim/core/types.ts';
import { loadGameDataFromDisk } from '../../tools/loadData.ts';
import { currentGoal } from './goals.ts';

const data = loadGameDataFromDisk();

/** Mid-morning on day two, fed, with an ID and too little money for work clothes. */
function seeker(): { engine: ReturnType<typeof startRun>; state: GameState } {
  const engine = startRun(data, { seed: 'goals', cityId: 'detroit' });
  const state = engine.getState() as GameState;
  state.hour = 34;
  state.finance.cash = 7500;
  state.player.items.push('id_card');
  state.player.needs.food = 80;
  return { engine, state };
}

/** Marks every job this person could get today as already applied for. */
function tryAllOpen({ engine, state }: ReturnType<typeof seeker>): void {
  const { place } = state.player;
  for (const job of data.jobs) {
    engine.dispatch({ type: 'travel', place: job.place });
    const open = engine
      .getActions()
      .some((a) => a.enabled && a.action.type === 'apply' && a.action.job === job.id);
    if (open) state.player.lastDone[`applied_${job.id}`] = 1;
  }
  engine.dispatch({ type: 'travel', place });
}

describe('the goal line while looking for work', () => {
  it('names an opening that can really be applied for at the place it points to', () => {
    const { engine, state } = seeker();
    const goal = currentGoal(state, data);
    expect(goal.text).toContain('Find a steady job');
    engine.dispatch({ type: 'travel', place: goal.place! });
    const open = engine.getActions().filter((a) => a.action.type === 'apply' && a.enabled);
    expect(open.some((a) => goal.text.includes(a.label.split(/: | \(/)[1]!.toLowerCase()))).toBe(
      true,
    );
  });

  it('names work clothes as the obstacle once every open job has been tried', () => {
    const run = seeker();
    const { state } = run;
    state.finance.cash = 3000;
    tryAllOpen(run);
    expect(currentGoal(state, data)).toMatchObject({ place: 'park' });
    expect(currentGoal(state, data).text).toContain('Save for work clothes: $30 of');
    state.finance.cash = 20000;
    expect(currentGoal(state, data)).toMatchObject({ text: 'Buy work clothes', place: 'market' });
  });

  it('then names the nearest job and what it still needs, matching the job list', () => {
    const run = seeker();
    const { engine, state } = run;
    state.player.items.push('work_clothes', 'phone');
    tryAllOpen(run);
    const goal = currentGoal(state, data);
    expect(goal.text).toContain('Qualify for a new job: ');
    const job = data.jobs.find((j) => goal.text.endsWith(j.title.toLowerCase()))!;
    engine.dispatch({ type: 'travel', place: job.place });
    const listed = engine
      .getActions()
      .find((a) => a.action.type === 'apply' && a.action.job === job.id)!;
    expect(listed.enabled).toBe(false);
    expect(goal.why).toContain(listed.blockedReason!);
  });

  it('suggests skills once every starter job has an application in', () => {
    const { state } = seeker();
    state.player.items.push('work_clothes', 'phone');
    state.player.housing.id = 'shared_room';
    for (const skill of Object.keys(state.player.skills)) {
      state.player.skills[skill as keyof typeof state.player.skills] = 100;
    }
    for (const job of data.jobs) state.player.lastDone[`applied_${job.id}`] = 1;
    expect(currentGoal(state, data)).toMatchObject({ place: 'library' });
    expect(currentGoal(state, data).text).toContain('while you wait');
  });
});

describe('the first dollars', () => {
  const at = (hour: number): GameState => {
    const engine = startRun(data, { seed: 'goals', cityId: 'detroit' });
    const state = engine.getState() as GameState;
    state.hour = hour;
    state.player.needs.food = 80;
    state.player.needs.sleep = 80;
    return state;
  };

  it('never points at a closed place without saying when it opens', () => {
    for (let hour = 24; hour < 48; hour++) {
      const goal = currentGoal(at(hour), data);
      if (goal.text !== 'Earn your first dollars') continue;
      const gig = data.gigs.find((g) => g.place === goal.place)!;
      const open = hour % 24 >= gig.from && hour % 24 <= gig.to;
      if (!open) expect(goal.why).toContain('Nothing is hiring');
    }
  });

  it('at 4 am names the hour the day labor office opens', () => {
    expect(currentGoal(at(28), data).why).toContain('opens at 5 am');
  });

  it('moves on as soon as anything has been earned', () => {
    const state = at(34);
    expect(currentGoal(state, data).text).toBe('Earn your first dollars');
    state.finance.incomeByDay[0] = 468;
    state.finance.cash += 468;
    expect(currentGoal(state, data).text).not.toBe('Earn your first dollars');
  });
});
