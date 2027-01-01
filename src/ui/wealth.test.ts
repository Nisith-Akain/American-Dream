import { describe, expect, it } from 'vitest';
import { loadGameData } from '../data/load.ts';
import { createGame } from '../sim/core/newGame.ts';
import type { GameState } from '../sim/core/types.ts';
import { dailyRun, isDaily } from './link.ts';
import { almost, newDay, payoff } from './recap.ts';
import { ladder, nextMove, nextRung } from './wealth.ts';

const data = loadGameData();
const fresh = (): GameState =>
  createGame(data, { seed: 'w', cityId: 'phoenix', name: 'T', sprite: 0 });

describe('the long view', () => {
  it('starts at the bottom of a ladder of six', () => {
    const state = fresh();
    expect(ladder(state, data)).toHaveLength(6);
    expect(nextRung(state, data)?.id).toBe('job');
    state.finance.cash = 5e9;
    expect(ladder(state, data).at(-1)!.have).toBe(ladder(state, data).at(-1)!.need);
  });
  it('puts costly debt first, then a cushion, then the fund', () => {
    const state = fresh();
    expect(nextMove(state, data).title).toContain('bank account');
    state.finance.hasBank = true;
    expect(nextMove(state, data).title).toContain('two months');
    state.finance.bank = 5e7;
    expect(nextMove(state, data).title).toContain('index fund');
    state.finance.debts.push({
      ...{ id: 1, kind: 'payday', label: 'Payday loan', balance: 30000, apr: 390 },
      ...{ minPayment: 1000, nextDueHour: 100, missed: 0 },
    } as GameState['finance']['debts'][number]);
    expect(nextMove(state, data).title).toContain('Payday loan');
  });
  it('sums a day up in one sentence, with something to look forward to', () => {
    const state = fresh();
    const day = newDay(state);
    state.finance.cash = 14_400;
    state.npcs[data.npcs[0]!.id]!.trust += 5;
    const text = payoff(state, data, day, 14_400);
    expect(text).toMatch(/^Today you earned \$144/);
    expect(text).toContain('remember your name');
    expect(almost(state, data)).not.toBeNull();
  });
  it('gives everybody the same run on the same day', () => {
    const cities = Object.keys(data.cities);
    const a = dailyRun(cities, new Date('2026-12-29T01:00:00Z'));
    expect(a).toEqual(dailyRun([...cities].reverse(), new Date('2026-12-29T23:00:00Z')));
    expect(a.seed).toBe('daily-2026-12-29');
    expect(isDaily(a.seed)).toBe(true);
    expect(isDaily('e2e')).toBe(false);
  });
});
