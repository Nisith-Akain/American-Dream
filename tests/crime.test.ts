/** Stocks, fights, guns, police and court. */
import { describe, expect, it } from 'vitest';
import { createContext } from '../src/sim/core/context.ts';
import { netWorth, stockValue } from '../src/sim/core/prices.ts';
import { deserialize, serialize } from '../src/sim/core/save.ts';
import type { CrimeId, GameState, Weapon } from '../src/sim/core/types.ts';
import { holdingValue } from '../src/sim/economy/stockSystem.ts';
import { resumeRun, startRun } from '../src/sim/index.ts';
import { startFight, viewScene } from '../src/sim/life/crimeSystem.ts';
import { arrest } from '../src/sim/life/law.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();
function setup(seed = 'crime', cityId = 'detroit') {
  const engine = startRun(data, { seed, cityId });
  const state = engine.getState() as GameState;
  state.hour = 34;
  state.player.items.push('id_card', 'phone');
  state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 90 };
  Object.assign(state.finance, { hasBank: true, bank: 2_000_000 });
  Object.assign(state.player.housing, { id: 'studio', rent: 0, periodDays: 30 });
  state.player.housing.nextDueHour = 1e6;
  state.player.housing.leaseEndsHour = 1e6;
  const ctx = createContext(state, data);
  const pick = (id: string): void => {
    const choice = viewScene(state, ctx)!.moves.findIndex((m) => m.id === id);
    expect(choice, id).toBeGreaterThanOrEqual(0);
    engine.dispatch({ type: 'choose', choice });
  };
  const can = (type: string) => engine.getActions().find((a) => a.action.type === type);
  return { engine, state, ctx, pick, can };
}
const mugging = (weapon: Weapon) => ({ started: false, robbery: true, weapon, text: 'Money.' });
/** Runs the same thing under many seeds. */
const often = <T>(times: number, run: (seed: string) => T): T[] =>
  Array.from({ length: times }, (_, i) => run(`s${i}`));

describe('stocks', () => {
  it('buy and sell at one price, so trading alone makes nothing', () => {
    const { engine, state } = setup();
    const before = netWorth(state);
    engine.dispatch({ type: 'buy_stock', stock: 'copperline', amount: 100_000 });
    expect(stockValue(state)).toBe(100_000);
    expect(netWorth(state)).toBe(before);
    engine.dispatch({
      type: 'sell_stock',
      stock: 'copperline',
      amount: holdingValue(state, 'copperline'),
    });
    expect(netWorth(state)).toBe(before);
    expect(state.finance.stocks).toEqual({});
  });

  it('refuse nonsense, short sales and money the player does not have', () => {
    const { engine, state } = setup();
    const before = serialize(state);
    for (const amount of [-5000, 0, Number.NaN, 9e9]) {
      engine.dispatch({ type: 'buy_stock', stock: 'copperline', amount });
      engine.dispatch({ type: 'sell_stock', stock: 'copperline', amount });
    }
    engine.dispatch({ type: 'buy_stock', stock: 'nothing', amount: 5000 });
    expect(serialize(state)).toBe(before);
  });

  it('move on weekdays only, and stay between nothing and a chart of limited length', () => {
    const { engine, state } = setup();
    state.player.activity = {
      ...{ type: 'trip', ref: 'x', label: '', hoursLeft: 1e6, hoursTotal: 1e6 },
    };
    let moved = 0;
    for (let day = 0; day < 365; day++) {
      const before = state.economy.stocks['copperline']!.price;
      engine.advance(24);
      if (state.economy.stocks['copperline']!.price !== before) moved++;
    }
    expect(moved).toBeGreaterThan(220);
    expect(moved).toBeLessThan(263);
    for (const { price, history } of Object.values(state.economy.stocks)) {
      expect(price).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(price)).toBe(true);
      expect(history.length).toBeLessThanOrEqual(90);
    }
  });

  it('can be wiped out, and the player is told', () => {
    const { engine, state } = setup();
    engine.dispatch({ type: 'buy_stock', stock: 'thistlemoor', amount: 50_000 });
    state.economy.stocks['thistlemoor']!.price = 2;
    engine.advance(24);
    expect(state.economy.stocks['thistlemoor']!.price).toBe(0);
    expect(state.finance.stocks['thistlemoor']).toBeUndefined();
    expect(state.events.notices.some((n) => n.text.includes('bankruptcy'))).toBe(true);
  });
});

describe('being robbed', () => {
  it('ends at once if the money is handed over, and nobody is hurt', () => {
    for (const weapon of ['none', 'knife', 'gun'] as const) {
      const { state, ctx, pick } = setup();
      state.finance.cash = 5000;
      startFight(state, ctx, mugging(weapon));
      pick('give');
      expect(state.scene).toBeNull();
      expect(state.events.pending).toBeNull();
      expect(state.finance.cash).toBe(0);
      expect(state.finance.bank).toBe(2_000_000);
      expect(state.player.needs.health).toBe(90);
    }
  });

  it('stops time until it is settled, and always can be', () => {
    often(60, (seed) => {
      const { engine, state, ctx, pick } = setup(seed);
      startFight(state, ctx, mugging('knife'));
      const { hour } = state;
      engine.advance(5);
      expect(state.hour).toBe(hour);
      let rounds = 0;
      while (state.scene && rounds++ < 60) pick('hit');
      expect(state.scene).toBeNull();
      expect(state.events.lastOutcome!.text).not.toContain('{');
    });
  });

  it('is won more often by someone who has trained', () => {
    const wins = (fighting: number): number =>
      often(150, (seed) => {
        const { state, ctx, pick } = setup(seed);
        state.player.fighting = fighting;
        startFight(state, ctx, mugging('none'));
        while (state.scene) pick('hit');
        return Number(state.player.collapses.length === 0);
      }).reduce((a, b) => a + b, 0);
    expect(wins(90)).toBeGreaterThan(wins(0) + 10);
  });

  it('is far more deadly to fight a gun than to hand over the money', () => {
    const hurt = often(100, (seed) => {
      const { state, ctx, pick } = setup(seed);
      startFight(state, ctx, mugging('gun'));
      while (state.scene) pick('hit');
      return state.player.collapses.length + (state.events.flags['killed'] ?? 0);
    });
    expect(hurt.filter((n) => n > 0).length).toBeGreaterThan(50);
  });
});

describe('guns', () => {
  const buyer = (city: string) => {
    const run = setup('gun', city);
    run.engine.dispatch({ type: 'travel', place: 'gun_shop' });
    return run;
  };

  it('need an ID, an address and a clean background check', () => {
    const { state, can } = buyer('phoenix');
    expect(can('buy_gun')!.enabled).toBe(true);
    state.player.law.record = 'felony';
    expect(can('buy_gun')!.blockedReason).toContain('felony');
    state.player.law.record = 'none';
    state.player.items = [];
    expect(can('buy_gun')!.blockedReason).toContain('ID');
    state.player.items = ['id_card'];
    state.player.housing.id = 'street';
    state.events.flags['mail_address'] = 1;
    expect(can('buy_gun')!.blockedReason).toContain('where you live');
  });

  it('follow each state on charges, assault convictions and purchase licenses', () => {
    const { state, can } = buyer('phoenix');
    state.player.law.charge = { crime: 'shoplifting', day: 99, selfDefense: false, ran: false };
    expect(can('buy_gun')!.enabled).toBe(true);
    state.player.law.charge.crime = 'robbery';
    expect(can('buy_gun')!.blockedReason).toContain('felony charge');
    state.player.law.charge = null;
    state.player.law.assaultDay = 0;
    expect(can('buy_gun')!.enabled).toBe(true);
    const west = buyer('san-francisco');
    west.state.player.law.assaultDay = 0;
    expect(west.can('buy_gun')!.blockedReason).toContain('assault');
    const north = buyer('detroit');
    expect(north.can('buy_gun')!.blockedReason).toContain('license');
    north.engine.dispatch({ type: 'travel', place: 'police' });
    north.engine.dispatch({ type: 'gun_license' });
    north.engine.advance(2);
    north.engine.dispatch({ type: 'travel', place: 'gun_shop' });
    expect(north.can('buy_gun')!.enabled).toBe(true);
  });

  it('are handed over after the waiting period where there is one', () => {
    const quick = buyer('phoenix');
    quick.engine.dispatch({ type: 'buy_gun' });
    expect(quick.state.player.items).toContain('handgun');
    const slow = buyer('san-francisco');
    slow.engine.dispatch({ type: 'buy_gun' });
    slow.engine.advance(1);
    expect(slow.state.player.items).not.toContain('handgun');
    expect(slow.can('collect_gun')!.enabled).toBe(false);
    slow.state.hour += 10 * 24;
    slow.engine.dispatch({ type: 'collect_gun' });
    expect(slow.state.player.items).toContain('handgun');
  });

  it('can only be used by someone who carries one', () => {
    const { engine, state, ctx } = setup();
    state.player.items.push('handgun');
    const ids = () => viewScene(state, ctx)!.moves.map((m) => m.id);
    startFight(state, ctx, mugging('none'));
    expect(ids()).not.toContain('draw');
    state.scene = null;
    state.events.pending = null;
    engine.dispatch({ type: 'carry', on: true });
    startFight(state, ctx, mugging('none'));
    expect(ids()).toContain('draw');
    expect(ids()).not.toContain('shoot');
  });

  it('bring the police when the player started it', () => {
    const outcomes = often(80, (seed) => {
      const { state, ctx, pick } = setup(seed);
      state.player.items.push('handgun');
      state.player.law.carrying = true;
      startFight(state, ctx, { started: true, robbery: false, weapon: 'none', text: 'x' });
      state.scene = { ...state.scene!, drawn: true } as GameState['scene'];
      while (state.scene?.kind === 'fight') pick('shoot');
      if (state.scene?.kind === 'chase') pick('stop');
      return state.player.law.charge !== null || state.player.collapses.length > 0;
    });
    expect(outcomes.every(Boolean)).toBe(true);
  });
});

describe('the law', () => {
  /** Arrested, out on bail, and brought to the day in court. */
  function toCourt(crime: CrimeId, seed = 'law') {
    const run = setup(seed);
    const { engine, state, ctx, pick } = run;
    arrest(state, ctx, crime);
    expect(viewScene(state, ctx)!.title).toBe('In jail');
    pick('rest');
    expect(state.player.activity?.type).toBe('jail');
    expect(state.player.place).toBe('police');
    engine.advance(24 * 3);
    state.player.law.charge!.day = Math.floor(state.hour / 24) + 1;
    for (let i = 0; i < 48 && state.scene === null; i++) {
      state.events.pending = null;
      engine.advance(1);
    }
    expect(viewScene(state, ctx)!.title).toBe('Your day in court');
    return run;
  }

  it('fines a first small offense, and it stays on the record', () => {
    const { state, pick } = toCourt('shoplifting');
    pick('plead');
    expect(state.player.law).toMatchObject({ record: 'misdemeanor', charge: null });
    expect(state.player.activity?.type).not.toBe('jail');
    expect(state.finance.debts.some((d) => d.kind === 'bill')).toBe(true);
  });

  it('sends people to jail for robbery, which costs them the job', () => {
    const { state, ctx, pick } = toCourt('robbery');
    state.player.job = {
      ...{ id: 'dishwasher', startedHour: 0, hourlyWage: 1500, performance: 60, warnings: 0 },
      ...{ daysWorked: 30, lastShiftDay: 1, unpaidGross: 0, lastRaiseHour: 0 },
    };
    pick('plead');
    expect(state.player.law.record).toBe('felony');
    expect(state.player.law.term).toEqual({ left: 120, total: 120 });
    expect(viewScene(state, ctx)!.text).toContain('120 days');
    expect(state.player.job).toBeNull();
  });

  it('keeps people alive in jail', () => {
    const { engine, state, pick } = toCourt('robbery');
    pick('plead');
    for (let i = 0; i < 200 && state.player.law.term; i++) {
      if (state.scene) pick('rest');
      else state.events.pending = null;
      engine.advance(24);
    }
    expect(state.player.law.term).toBeNull();
    expect(state.player.collapses).toHaveLength(0);
    expect(state.player.needs.food).toBeGreaterThan(30);
  });

  it('leaves people alone while they are out of town', () => {
    const { engine, state } = setup();
    state.player.items.push('handgun');
    Object.assign(state.player.law, { carrying: true, wanted: 100, wantedFor: 'robbery' });
    state.player.activity = {
      ...{ type: 'trip', ref: 'x', label: '', hoursLeft: 2400, hoursTotal: 2400 },
    };
    engine.advance(2000);
    expect(state.player.activity.type).toBe('trip');
    expect(state.player.law.arrests).toBe(0);
  });

  it('is kinder to people who hire a lawyer', () => {
    const cleared = (move: string): number =>
      often(120, (seed) => {
        const { state, pick } = toCourt('assault', seed);
        pick(move);
        return Number(state.player.law.record === 'none');
      }).reduce((a, b) => a + b, 0);
    expect(cleared('lawyer')).toBeGreaterThan(cleared('defender') + 8);
  });

  it('ends the run in prison when the sentence outlasts it', () => {
    const { engine, state, pick } = toCourt('killing');
    state.hour = 1700 * 24 + 10;
    pick('plead');
    engine.advance(1);
    expect(state.ending?.id).toBe('prison');
  });

  it('makes crime a poor living', () => {
    const run = setup('thief');
    const { engine, state } = run;
    const before = netWorth(state);
    for (let day = 0; day < 240 && !state.ending; day++) {
      state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 90 };
      if (state.events.pending) engine.dispatch({ type: 'choose', choice: 0 });
      state.hour += (34 - (state.hour % 24)) % 24;
      engine.dispatch({ type: 'travel', place: 'mall' });
      engine.dispatch({ type: 'shoplift' });
      engine.advance(24);
    }
    expect(state.player.law.arrests).toBeGreaterThan(5);
    expect(netWorth(state) - before).toBeLessThan(200_000);
  });
});

describe('saves from before all this', () => {
  it('open with a clean record and a stock market', () => {
    const { state } = setup();
    const old = JSON.parse(serialize(state)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    old['version'] = 2;
    const drop = (from: Record<string, unknown>, ...keys: string[]) =>
      Object.fromEntries(Object.entries(from).filter(([key]) => !keys.includes(key)));
    old['player'] = drop(old['player'], 'law', 'fighting');
    old['finance'] = drop(old['finance'], 'stocks');
    old['economy'] = drop(old['economy'], 'stocks');
    const loaded = resumeRun(data, deserialize(JSON.stringify(drop(old, 'scene')))).getState();
    expect(loaded.player.law.record).toBe('none');
    expect(Object.keys(loaded.economy.stocks)).toHaveLength(data.stocks.length);
  });
});
