/** Arms, tills, stars, notice before a layoff, skipping ahead, lending a hand and shop games. */
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data/load.ts';
import { createContext } from '../src/sim/core/context.ts';
import { createGame } from '../src/sim/core/newGame.ts';
import { armOf, armsOf } from '../src/sim/core/status.ts';
import type { Action, Engine, GameState, PlaceId } from '../src/sim/core/types.ts';
import { resumeRun } from '../src/sim/index.ts';
import { policeArmed, starsOf } from '../src/sim/life/law.ts';
import { dealAt } from '../src/sim/life/shopSystem.ts';

const data = loadGameData();
function setUp(place: PlaceId, seed = 'arms'): { state: GameState; engine: Engine } {
  const state = createGame(data, { seed, cityId: 'phoenix', name: 'T', sprite: 0 });
  Object.assign(state.player, { place, outside: false });
  state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 90 };
  state.finance.cash = 500_000;
  state.hour = 24 + 11;
  return { state, engine: resumeRun(data, state) };
}
const find = (engine: Engine, type: Action['type']) =>
  engine.getActions().find((o) => o.action.type === type);

describe('arms', () => {
  it('sells three guns and a bat, and lets the player choose what is in their hand', () => {
    const { state, engine } = setUp('gun_shop');
    engine.dispatch({ type: 'buy_bat' });
    engine.advance(3);
    expect(state.player.items).toContain('bat');
    expect(armOf(state.player)).toBe('bat');
    state.player.items.push('shotgun', 'rifle');
    expect(armsOf(state.player)).toEqual(['fist', 'bat']);
    engine.dispatch({ type: 'carry', on: true });
    expect(armsOf(state.player)).toContain('rifle');
    engine.dispatch({ type: 'wield', arm: 'fist' });
    expect(armOf(state.player)).toBe('fist');
    engine.dispatch({ type: 'wield', arm: 'handgun' });
    expect(armOf(state.player)).toBe('fist');
  });
});

describe('tills', () => {
  const rob = (): ReturnType<typeof setUp> => {
    const run = setUp('bank');
    run.state.player.items.push('bat');
    run.engine.dispatch({ type: 'rob_store' });
    return run;
  };
  it('needs something in hand, and says so', () => {
    const { engine } = setUp('bank');
    expect(find(engine, 'rob_store')?.blockedReason).toMatch(/empty hands/);
  });
  it('brings armed police, and pays only whoever gets away', () => {
    const { state, engine } = rob();
    const { scene } = state;
    expect(scene?.kind).toBe('chase');
    if (scene?.kind !== 'chase') return;
    expect(starsOf(scene)).toBe(5);
    expect(policeArmed(scene)).toBe(true);
    expect(state.finance.cash).toBe(500_000);
    engine.dispatch({ type: 'chase_over', away: true });
    expect(state.finance.cash).toBeGreaterThanOrEqual(500_000 + 180_000);
    const caught = rob();
    caught.engine.dispatch({ type: 'chase_over', away: false });
    expect(caught.state.finance.cash).toBeLessThanOrEqual(500_000);
    expect(caught.state.player.items).not.toContain('bat');
  });
  it('gets worse when an officer is hit', () => {
    const { state, engine } = setUp('park');
    Object.assign(state.player, { outside: true });
    state.player.items.push('handgun');
    state.player.law.carrying = true;
    engine.dispatch({ type: 'strike', weapon: 'fist', hit: true, who: 1 });
    for (let i = 0; i < 40 && state.scene?.kind !== 'chase'; i++) {
      engine.dispatch({ type: 'strike', weapon: 'gun', hit: false });
    }
    if (state.scene?.kind !== 'chase') throw new Error('Nobody called the police');
    const before = starsOf(state.scene);
    engine.dispatch({ type: 'strike', weapon: 'gun', hit: true, officer: true });
    expect(state.scene?.kind === 'chase' && starsOf(state.scene)).toBeGreaterThanOrEqual(
      Math.max(4, before),
    );
  });
  it('lets somebody on the run take a car, and lose it again', () => {
    const { state, engine } = rob();
    engine.dispatch({ type: 'grab_car', car: data.cars[0]!.id });
    expect(state.player.car?.stolen).toBe(true);
    engine.dispatch({ type: 'wreck_car' });
    expect(state.player.car).toBeNull();
  });
  it('gives nobody a free car when no one is after them', () => {
    const { state, engine } = setUp('park');
    engine.dispatch({ type: 'grab_car', car: data.cars[0]!.id });
    expect(state.player.car).toBeNull();
  });
});

describe('work', () => {
  const hire = (state: GameState): void => {
    state.player.job = {
      ...{ id: 'dishwasher', startedHour: 0, hourlyWage: 1500, performance: 60, warnings: 0 },
      ...{ daysWorked: 0, lastShiftDay: -1, unpaidGross: 0, lastRaiseHour: 0, shiftStart: 13 },
    };
  };
  it('tells people two weeks before a layoff, and pays them on the way out', () => {
    const { state, engine } = setUp('park');
    hire(state);
    const job = state.player.job!;
    job.endsHour = state.hour + 48;
    const { cash } = state.finance;
    for (let i = 0; i < 4 && state.player.job; i++) {
      Object.assign(job, { lastShiftDay: 1e6, warnings: 0 });
      state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 90 };
      state.events.pending = null;
      engine.advance(24);
    }
    expect(state.player.job).toBeNull();
    expect(state.finance.ledger.some((e) => e.reason === 'Severance pay' && e.amount > 0)).toBe(
      true,
    );
    expect(state.finance.cash + state.finance.bank).toBeGreaterThan(cash);
  });
  it('skips to the next shift, and starts it', () => {
    const { state, engine } = setUp('park');
    hire(state);
    state.player.housing.id = 'studio';
    engine.dispatch({ type: 'skip', to: 'shift' });
    for (let i = 0; i < 6 && state.player.activity?.type !== 'work'; i++) engine.advance(1);
    expect(state.player.activity?.type).toBe('work');
    // On the hour, so nobody had a reason to notice.
    expect(state.player.job!.performance).toBe(60);
    expect(state.events.notices.some((note) => /late/.test(note.text))).toBe(false);
  });
  it('notices a helping hand, three times a shift', () => {
    const { state, engine } = setUp('diner');
    hire(state);
    state.player.job!.shiftStart = 11;
    engine.dispatch({ type: 'hustle' });
    expect(state.player.job!.performance).toBe(60);
    engine.dispatch({ type: 'work' });
    for (let i = 0; i < 6; i++) engine.dispatch({ type: 'hustle' });
    expect(state.player.job!.performance).toBeCloseTo(61.2);
  });
});

describe('day work', () => {
  it('pays a little more for every helping hand', () => {
    const pay = (hands: number): number => {
      const { state, engine } = setUp('labor_office', 'gig');
      state.player.activity = {
        ...{ type: 'gig', ref: 'day_labor', label: 'Day labor', hoursLeft: 2, hoursTotal: 8 },
      } as GameState['player']['activity'];
      for (let i = 0; i < hands; i++) engine.dispatch({ type: 'hustle' });
      const { cash } = state.finance;
      engine.advance(2);
      return state.finance.cash - cash;
    };
    expect(pay(0)).toBeGreaterThan(0);
    expect(pay(3) / pay(0)).toBeCloseTo(1.12, 2);
    expect(pay(9)).toBe(pay(3));
  });
});

describe('shops', () => {
  it('has one game per shop, once a day, and never as a living', () => {
    const { state, engine } = setUp('cafe');
    const { cash } = state.finance;
    const spot = data.spots.find((one) => one.place === 'cafe')!;
    engine.dispatch({ type: 'play_spot', spot: spot.id, score: 99 });
    expect(state.events.lastOutcome?.text).toContain(spot.prizes[3]!.text);
    engine.advance(2);
    const after = state.finance.cash;
    engine.dispatch({ type: 'play_spot', spot: spot.id, score: 3 });
    expect(state.finance.cash).toBe(after);
    expect(find(engine, 'play_spot')?.enabled).toBe(false);
    const most = data.spots
      .map((one) => Math.max(...one.prizes.map((prize) => prize.money ?? 0)))
      .sort((a, b) => b - a)
      .reduce((sum, money, i) => sum + money * 0.5 ** i, 0);
    expect(most).toBeLessThan(35);
    expect(after - cash).toBeLessThan(2000);
  });
  it('has a deal of the day, the same however often it is looked at', () => {
    const { state } = setUp('market');
    const ctx = createContext(state, data);
    const { rngState } = state;
    const deal = dealAt(state, ctx, 'market');
    expect(deal).not.toBeNull();
    expect(dealAt(state, ctx, 'market')).toBe(deal);
    expect(state.rngState).toBe(rngState);
  });
});
