import { describe, expect, it } from 'vitest';
import { loadGameDataFromDisk } from '../../tools/loadData.ts';
import { createGame } from '../sim/core/newGame.ts';
import type { GameState } from '../sim/core/types.ts';
import { resumeRun } from '../sim/index.ts';
import { lossOf, newDay, openedDay, paydayOf, recapOf, watch } from './recap.ts';

const data = loadGameDataFromDisk();
const fresh = (): GameState => createGame(data, { seed: 'recap', cityId: 'phoenix' });
const pay = (state: GameState, amount: number, reason: string): void => {
  state.finance.cash += amount;
  state.finance.ledger.push({ hour: state.hour, amount, reason, balance: state.finance.cash });
};

describe('payday', () => {
  it('names the first money, and then the best pay so far', () => {
    const state = fresh();
    const last = () => state.finance.ledger.slice(-1);
    pay(state, 1400, data.gigs[0]!.title);
    expect(paydayOf(state, data, last())).toMatchObject({
      amount: 1400,
      title: 'Your first money',
    });
    pay(state, 10900, 'Paycheck ($124.00 before $15.00 tax)');
    expect(paydayOf(state, data, last())).toMatchObject({ title: 'Your best pay yet' });
    pay(state, 9000, 'Paycheck ($100.00 before $10.00 tax)');
    expect(paydayOf(state, data, last())).toMatchObject({ amount: 9000, title: 'Paycheck' });
  });
  it('is not for gifts, sales or spending', () => {
    const state = fresh();
    pay(state, 500, 'Found on the street');
    pay(state, -300, 'Cheap meal');
    expect(paydayOf(state, data, state.finance.ledger.slice(-2))).toBeNull();
    expect(paydayOf(state, data, [])).toBeNull();
  });
});

describe('a lost shift', () => {
  it('is recognised in the words the game really uses', () => {
    const state = fresh();
    const def = data.jobs.find((job) => job.id === 'dishwasher')!;
    state.player.job = {
      id: def.id,
      startedHour: 0,
      hourlyWage: 1500,
      performance: 60,
      warnings: 0,
      daysWorked: 0,
      lastShiftDay: -1,
      unpaidGross: 0,
      lastRaiseHour: 0,
    } as NonNullable<GameState['player']['job']>;
    const engine = resumeRun(data, state);
    const seen = new Set<string>();
    for (let i = 0; i < 24 * 14 && !engine.getState().ending; i++) {
      if (engine.getState().events.pending) engine.dispatch({ type: 'choose', choice: 0 });
      engine.advance(1);
      for (const note of engine.getState().events.notices) {
        const loss = lossOf(note.text);
        if (loss) seen.add(loss.title);
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(['Missed shift', 'You lost your job']));
  });
});

describe('the recap', () => {
  it('adds up the day, and names what came close and what is due', () => {
    const state = fresh();
    const day = newDay(state);
    pay(state, 10900, 'Paycheck ($124.00 before $15.00 tax)');
    pay(state, -700, 'Cheap meal');
    state.player.needs.food = 11;
    watch(day, state);
    state.player.needs.food = 80;
    watch(day, state);
    const recap = recapOf(state, data, day);
    expect(recap).toMatchObject({ earned: 10900, spent: 700 });
    expect(recap.top[0]).toEqual(['Paycheck', 10900]);
    expect(recap.close[0]).toContain('fell to 11');
    expect(recap.due.join()).toContain('Shelter check-in closes');
  });
  it('knows what a day began with after loading a save in the middle of it', () => {
    const state = fresh();
    const before = newDay(state).money;
    state.hour += 3;
    pay(state, 2500, 'Paycheck');
    expect(openedDay(state).money).toBe(before);
  });
});
