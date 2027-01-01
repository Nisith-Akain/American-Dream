import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../data/load.ts';
import { createContext } from '../core/context.ts';
import { createGame } from '../core/newGame.ts';
import { planRoutine } from '../core/routine.ts';
import type { GameState, JobState } from '../core/types.ts';
import { resumeRun } from '../index.ts';
import { fitShift, heldJobs, hourRate } from './jobs.ts';

const data = loadGameData();
/** Pay before tax received so far today. */
const earned = (state: Readonly<GameState>): number =>
  state.finance.incomeByDay.reduce((sum, day) => sum + day, 0);
const def = (id: string) => data.jobs.find((j) => j.id === id)!;
const held = (id: string): JobState => ({
  id,
  startedHour: 0,
  hourlyWage: 1000,
  performance: 70,
  warnings: 0,
  daysWorked: 5,
  lastShiftDay: -1,
  unpaidGross: 0,
  lastRaiseHour: 0,
});
/** A Monday morning with one job, at the hour that job starts. */
function atWork(id: string): GameState {
  const state = createGame(data, { cityId: 'detroit', seed: 'jobs', name: 'Sam', sprite: 0 });
  state.hour += (def(id).startHour - (state.hour % 24) + 24) % 24;
  state.player.job = held(id);
  state.player.place = def(id).place;
  return state;
}

describe('several jobs', () => {
  it('moves a clashing shift, and refuses when the day is full', () => {
    const first = def('bookkeeper');
    const taken = [{ days: first.days, start: first.startHour, hours: first.hours }];
    const second = fitShift(taken, def('office_clerk'))!;
    expect(second).toBeGreaterThanOrEqual(first.startHour + first.hours - 0);
    taken.push({ days: first.days, start: second, hours: 8 });
    expect(fitShift(taken, def('help_desk'))).toBeNull();
  });

  it('works the named job and keeps the other', () => {
    const state = atWork('office_clerk');
    state.player.otherJobs = [{ ...held('barista'), shiftStart: state.hour % 24 }];
    state.hour += 48; // Wednesday is a working day for both.
    const engine = resumeRun(data, state);
    engine.dispatch({ type: 'work', job: 'barista' });
    expect(heldJobs(engine.getState().player).map((j) => j.id)).toEqual([
      'barista',
      'office_clerk',
    ]);
  });
});

describe('stopping and overtime', () => {
  it('pays for the hours worked when a shift is cut short', () => {
    const engine = resumeRun(data, atWork('office_clerk'));
    engine.dispatch({ type: 'work' });
    engine.advance(3);
    engine.dispatch({ type: 'stop_activity' });
    const { player } = engine.getState();
    expect(player.activity).toBeNull();
    expect(earned(engine.getState())).toBe(3000);
    expect(player.job!.unpaidGross).toBe(0);
  });

  it('pays overtime only past 40 hours in the week, up to the daily limit', () => {
    const engine = resumeRun(data, atWork('office_clerk'));
    engine.dispatch({ type: 'work' });
    engine.advance(8);
    engine.dispatch({ type: 'overtime', hours: 4 });
    engine.advance(4);
    expect(earned(engine.getState())).toBe(12_000);
    engine.dispatch({ type: 'overtime', hours: 8 });
    expect(engine.getState().player.activity).toBeNull();

    const late = atWork('office_clerk');
    late.player.job!.weekHours = 38;
    const next = resumeRun(data, late);
    next.dispatch({ type: 'work' });
    next.advance(8);
    expect(earned(next.getState())).toBe(2000 + 6 * 1500);
  });

  it('follows the daily rule in California only', () => {
    expect(hourRate('san-francisco', 9, 9)).toBe(1.5);
    expect(hourRate('san-francisco', 13, 13)).toBe(2);
    expect(hourRate('detroit', 13, 13)).toBe(1);
    expect(hourRate('detroit', 1, 41)).toBe(1.5);
  });

  it('takes the job that was cut, not the one worked last', () => {
    const lost = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const state = atWork('office_clerk');
      state.seed = `cut${i}`;
      state.rngState = i * 7919 + 1;
      state.economy.phase = 'recession';
      // The one worked last is safe as houses. The other hangs by a thread.
      state.player.job!.performance = 100;
      state.player.otherJobs = [{ ...held('barista'), performance: 0, shiftStart: 18 }];
      const before = heldJobs(state.player);
      const engine = resumeRun(data, state);
      // Long enough for a month to turn and the two weeks of notice after it to pass.
      for (let day = 0; day < 60 && heldJobs(state.player).length === 2; day++) {
        for (const job of before) Object.assign(job, { lastShiftDay: 1e6, warnings: 0 });
        state.events.pending = null;
        state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 90 };
        engine.advance(24);
      }
      for (const job of before) if (!heldJobs(state.player).includes(job)) lost.add(job.id);
    }
    expect(lost).toContain('barista');
  });

  it('sleeps through a shift rather than dropping, when the routine runs two jobs', () => {
    const next = (sleep: number) => {
      const state = atWork('office_clerk');
      state.hour += 48;
      state.player.housing.id = 'studio';
      state.player.place = 'home';
      state.player.otherJobs = [{ ...held('barista'), shiftStart: 18 }];
      state.player.needs = { food: 90, sleep, health: 90, hygiene: 90, calm: 90 };
      return planRoutine(state, createContext(state, data));
    };
    expect(next(10)).toMatchObject({ type: 'sleep' });
    expect(next(60)).not.toMatchObject({ type: 'sleep' });
  });

  it('never gives more for stopping and starting again than for seeing it through', () => {
    const night = (hours: number): number => {
      const state = atWork('office_clerk');
      state.player.housing.id = 'studio';
      state.player.needs.calm = 10;
      state.player.place = 'home';
      const engine = resumeRun(data, state);
      engine.dispatch({ type: 'sleep', where: 'home' });
      engine.advance(hours);
      engine.dispatch({ type: 'stop_activity' });
      return engine.getState().player.needs.calm;
    };
    expect(night(5)).toBeLessThan(night(99));

    const engine = resumeRun(data, atWork('office_clerk'));
    engine.dispatch({ type: 'work' });
    engine.advance(2);
    engine.dispatch({ type: 'stop_activity' });
    engine.dispatch({ type: 'work' });
    expect(engine.getState().player.activity).toBeNull();
  });
});
