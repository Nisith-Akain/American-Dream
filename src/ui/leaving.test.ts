import { describe, expect, it } from 'vitest';
import { formatMoney } from '../sim/core/prices.ts';
import { liquid } from '../sim/core/status.ts';
import type { GameState } from '../sim/core/types.ts';
import { startRun } from '../sim/index.ts';
import { loadGameDataFromDisk } from '../../tools/loadData.ts';
import { leaving } from './leaving.ts';

const data = loadGameDataFromDisk();
/** Rich, housed by `rent` or `buy_home`, and with the move behind them. */
function housed(action: 'studio' | 'house') {
  const engine = startRun(data, { seed: 'leaving', cityId: 'phoenix' });
  const state = engine.getState() as GameState;
  state.hour = 10;
  state.player.items.push('id_card');
  state.finance.hasBank = true;
  state.finance.bank = 200_000_000;
  state.finance.credit = 800;
  if (action === 'studio') {
    state.player.place = 'apartments';
    engine.dispatch({ type: 'rent', housing: 'studio' });
  } else {
    state.player.place = 'realty';
    const down = 20 as never;
    for (const home of data.homes) {
      if (state.player.housing.id !== 'owned')
        engine.dispatch({ type: 'buy_home', home: home.id, down });
    }
  }
  state.player.activity = null;
  return { engine, state };
}
const said = (state: GameState, type: 'move_out' | 'quit_job'): string =>
  leaving(state, data, { type })?.lines.join(' ') ?? '';

describe('leaving a home or a job', () => {
  it('has nothing to ask without either', () => {
    const { state } = housed('studio');
    state.player.housing.id = 'street';
    expect(leaving(state, data, { type: 'move_out' })).toBeNull();
    expect(leaving(state, data, { type: 'quit_job' })).toBeNull();
  });
  it('gives back the deposit it promised, and the rent stops', () => {
    const { engine, state } = housed('studio');
    const { deposit } = state.player.housing;
    expect(deposit).toBeGreaterThan(0);
    expect(said(state, 'move_out')).toContain(`You get ${formatMoney(deposit)} of your deposit`);
    const before = liquid(state);
    engine.dispatch({ type: 'move_out' });
    expect(liquid(state) - before).toBe(deposit);
    expect(state.player.housing).toMatchObject({ id: 'street', rent: 0 });
  });
  it('names the rent that is still owed, and that is the bill that comes', () => {
    const { engine, state } = housed('studio');
    state.player.housing.owed = state.player.housing.deposit + 12_300;
    expect(said(state, 'move_out')).toContain(`You still owe ${formatMoney(12_300)}`);
    engine.dispatch({ type: 'move_out' });
    expect(state.finance.debts.map((debt) => debt.balance)).toEqual([12_300]);
  });
  it('sells a home for exactly what it said', () => {
    const { engine, state } = housed('house');
    expect(state.player.housing.id).toBe('owned');
    const before = liquid(state);
    const words = said(state, 'move_out');
    engine.dispatch({ type: 'move_out' });
    expect(words).toContain(`You keep ${formatMoney(liquid(state) - before)}.`);
    expect(state.finance.debts).toEqual([]);
  });
  it('says so when the sale does not cover the mortgage', () => {
    const { engine, state } = housed('house');
    state.player.housing.homeValue = Math.round(state.player.housing.homeValue / 2);
    const words = said(state, 'move_out');
    engine.dispatch({ type: 'move_out' });
    const [bill] = state.finance.debts;
    expect(words).toContain(`That is ${formatMoney(bill!.balance)} too little`);
  });
  it('tells whoever quits their only job that the rent goes on', () => {
    const { engine, state } = housed('studio');
    const job = (id: string) => ({
      ...{ id, hourlyWage: 1500, performance: 50, daysWorked: 0, warnings: 0 },
      ...{ unpaidGross: 9000, lastShiftDay: -1 },
    });
    const [one, two] = data.jobs;
    state.player.job = job(one!.id) as never;
    expect(said(state, 'quit_job')).toMatch(/already worked are paid out now.*no job, and \$/);
    state.player.otherJobs = [job(two!.id) as never];
    expect(said(state, 'quit_job')).toContain('You keep your other work');
    engine.dispatch({ type: 'quit_job', job: two!.id });
    expect(state.player.job).toMatchObject({ id: one!.id });
    expect(state.player.otherJobs).toEqual([]);
  });
});
