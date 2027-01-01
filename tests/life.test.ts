/** Homes, vacations and strangers. */
import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../src/sim/core/save.ts';
import { netWorth } from '../src/sim/core/prices.ts';
import type { DownPayment, GameState } from '../src/sim/core/types.ts';
import { resumeRun, startRun } from '../src/sim/index.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();
/** Day three at 10 am, with an ID, good credit and money in the bank. */
function setup(dollars = 0) {
  const engine = startRun(data, { seed: 'life', cityId: 'detroit' });
  const state = engine.getState() as GameState;
  state.hour = 58;
  state.player.items.push('id_card');
  state.finance.hasBank = true;
  state.finance.bank = dollars * 100;
  state.finance.credit = 760;
  return { engine, state };
}
const mortgageOf = (state: GameState) => state.finance.debts.find((d) => d.kind === 'mortgage');

describe('buying a home', () => {
  const buy = (home: string, down: number) => {
    const run = setup(3_000_000);
    run.engine.dispatch({ type: 'travel', place: 'realty' });
    run.engine.dispatch({ type: 'buy_home', home, down: down as DownPayment });
    return run;
  };

  it('is offered for every home at every down payment, only at the agent', () => {
    const { engine } = setup();
    const offers = () => engine.getActions().filter((a) => a.action.type === 'buy_home').length;
    expect(offers()).toBe(0);
    engine.dispatch({ type: 'travel', place: 'realty' });
    expect(offers()).toBe(data.homes.length * 3);
  });

  it.each([5, 10, 20])('with %i%% down leaves the rest as a mortgage', (down) => {
    const { state } = buy('canal_condo', down);
    const { housing } = state.player;
    expect(housing.id).toBe('owned');
    expect(housing.homeId).toBe('canal_condo');
    expect(mortgageOf(state)!.balance / housing.homeValue).toBeCloseTo(1 - down / 100, 4);
    const paid = 3_000_000 * 100 - state.finance.bank;
    expect(paid / housing.homeValue).toBeCloseTo(down / 100 + 0.03, 4);
    // Closing costs are the only thing lost on the day.
    expect(netWorth(state)).toBeLessThan(3_000_000 * 100);
  });

  it('costs more for a better home, and a bigger down payment means smaller payments', () => {
    const payment = (home: string, down: number) => mortgageOf(buy(home, down).state)!.minPayment;
    expect(payment('heights_villa', 10)).toBeGreaterThan(payment('canal_condo', 10) * 3);
    expect(payment('canal_condo', 20)).toBeLessThan(payment('canal_condo', 5));
  });

  it('refuses invented homes and down payments', () => {
    expect(buy('castle', 10).state.player.housing.id).toBe('street');
    expect(buy('canal_condo', 0).state.player.housing.id).toBe('street');
    expect(buy('canal_condo', Number.NaN).state.player.housing.id).toBe('street');
  });

  it('needs income or savings to match', () => {
    const { engine, state } = setup(1);
    // Enough to move in, and not much more.
    const price = data.cities['detroit']!.housing.homePrice.value;
    state.finance.bank = Math.round(price * 0.14) * 100;
    engine.dispatch({ type: 'travel', place: 'realty' });
    engine.dispatch({ type: 'buy_home', home: 'canal_condo', down: 10 });
    expect(state.player.housing.id).toBe('street');
    const offer = engine
      .getActions()
      .find((a) => a.action.type === 'buy_home' && a.action.home === 'canal_condo')!;
    expect(offer.blockedReason).toMatch(/proof of/);
  });
});

describe('vacations', () => {
  const trip = data.trips.find((t) => t.id === 'lake_weekend')!;

  it('cost what they say, take as long as they say, and send you back rested', () => {
    const { engine, state } = setup(5000);
    state.player.needs = { food: 50, sleep: 50, health: 70, hygiene: 50, calm: 30 };
    engine.dispatch({ type: 'travel', place: 'airport' });
    engine.dispatch({ type: 'vacation', trip: trip.id });
    expect(state.finance.bank).toBe(5000 * 100 - trip.cost * 100);
    expect(state.player.activity?.hoursLeft).toBe(trip.days * 24);
    engine.advance(trip.days * 24);
    expect(state.player.activity).toBeNull();
    expect(state.player.needs.food).toBeGreaterThan(80);
    expect(state.player.needs.calm).toBeGreaterThan(45);
  });

  it('need the boss to agree, and then do not count as missed shifts', () => {
    const { engine, state } = setup(5000);
    state.player.job = {
      ...{ id: 'dishwasher', startedHour: 0, hourlyWage: 1500, performance: 60, warnings: 0 },
      ...{ daysWorked: 3, lastShiftDay: 1, unpaidGross: 0, lastRaiseHour: 0 },
    };
    engine.dispatch({ type: 'travel', place: 'airport' });
    engine.dispatch({ type: 'vacation', trip: trip.id });
    expect(state.player.activity).toBeNull();
    state.player.job.daysWorked = 40;
    state.player.job.lastShiftDay = 2;
    engine.dispatch({ type: 'vacation', trip: trip.id });
    engine.advance(trip.days * 24);
    expect(state.player.job?.warnings).toBe(0);
  });

  it('are worth less when they come one after another', () => {
    const { engine, state } = setup(50_000);
    const gain = (): number => {
      state.player.needs.calm = 20;
      state.hour += (34 - (state.hour % 24)) % 24;
      engine.dispatch({ type: 'travel', place: 'airport' });
      engine.dispatch({ type: 'vacation', trip: trip.id });
      engine.advance(trip.days * 24);
      return state.player.needs.calm - 20;
    };
    expect(gain()).toBeGreaterThan(gain() + 5);
  });
});

describe('strangers', () => {
  const greet = () => {
    const run = setup();
    run.engine.dispatch({ type: 'greet' });
    run.engine.advance(1);
    return run;
  };

  it('have a name and a face, and the conversation is a real choice', () => {
    const { engine, state } = greet();
    const { pending } = state.events;
    expect(pending?.stranger?.name).toBeTruthy();
    const def = data.events.find((e) => e.id === pending!.eventId)!;
    expect(def.trigger).toBe('stranger');
    engine.dispatch({ type: 'choose', choice: 0 });
    expect(state.events.pending).toBeNull();
    expect(state.events.lastOutcome!.text).not.toContain('{');
  });

  it('are the same people for the same seed', () => {
    expect(greet().state.events.pending).toEqual(greet().state.events.pending);
  });

  it('cannot be stopped all day long', () => {
    const { engine, state } = setup();
    let met = 0;
    for (let i = 0; i < 8; i++) {
      engine.dispatch({ type: 'greet' });
      engine.advance(1);
      if (!state.events.pending) continue;
      met++;
      state.events.pending = null;
      state.events.history = {};
    }
    expect(met).toBe(3);
  });
});

describe('promises kept', () => {
  it('a long-stay bed is there every night until it runs out', () => {
    const { engine, state } = setup();
    state.events.flags['held_bed'] = 2;
    for (const expected of [true, true]) {
      state.hour += (20 - (state.hour % 24) + 24) % 24;
      engine.dispatch({ type: 'travel', place: 'shelter' });
      engine.dispatch({ type: 'shelter_bed' });
      engine.advance(1);
      expect(state.player.hasShelterBed).toBe(expected);
      state.events.pending = null;
      engine.advance(5);
    }
    expect(state.events.flags['held_bed']).toBe(0);
  });

  it('an event that takes hours waits for the end of a shift', () => {
    const { engine, state } = setup();
    state.hour = 54;
    engine.dispatch({ type: 'travel', place: 'labor_office' });
    const slow = data.events.find(
      (e) =>
        e.conditions.length === 0 &&
        e.npc === null &&
        e.choices.some((c) => c.outcomes.some((o) => o.effects.some((x) => x.type === 'time'))),
    )!;
    state.player.activity = {
      ...{ type: 'gig', ref: 'day_labor', label: 'Day labor', hoursLeft: 6, hoursTotal: 8 },
    };
    state.events.scheduled = [{ eventId: slow.id, atHour: state.hour + 1, npc: null }];
    engine.advance(5);
    expect(state.events.pending).toBeNull();
    engine.advance(3);
    expect(state.events.pending?.eventId).toBe(slow.id);
  });
});

describe('older saves', () => {
  it('still open, with the new characters added', () => {
    const { state } = setup();
    const old = JSON.parse(serialize(state)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    old['version'] = 1;
    delete old['player'].housing.homeId;
    const last = data.npcs.at(-1)!.id;
    old['npcs'] = Object.fromEntries(Object.entries(old['npcs']).filter(([id]) => id !== last));
    const loaded = deserialize(JSON.stringify(old));
    expect(loaded.player.housing.homeId).toBeNull();
    const again = resumeRun(data, loaded).getState();
    expect(again.npcs[last]).toBeDefined();
  });
});
