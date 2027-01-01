/** Chases, days in jail, cars, strangers, and what the town says about you. */
import { describe, expect, it } from 'vitest';
import { createContext } from '../src/sim/core/context.ts';
import { createGame } from '../src/sim/core/newGame.ts';
import { carValue, netWorth } from '../src/sim/core/prices.ts';
import { deserialize, serialize } from '../src/sim/core/save.ts';
import type { Action, GameState } from '../src/sim/core/types.ts';
import { resumeRun, startRun } from '../src/sim/index.ts';
import { viewScene } from '../src/sim/life/crimeSystem.ts';
import { arrest, jail, police } from '../src/sim/life/law.ts';
import { applyChance } from '../src/sim/work/workSystem.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();
function setup(seed = 'street') {
  const engine = startRun(data, { seed, cityId: 'phoenix' });
  const state = engine.getState() as GameState;
  state.hour = 34;
  state.player.items.push('id_card', 'phone');
  state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 90 };
  Object.assign(state.finance, { hasBank: true, bank: 2_000_000 });
  Object.assign(state.player.housing, { id: 'studio', rent: 0, periodDays: 30 });
  state.player.housing.nextDueHour = 1e6;
  state.player.housing.leaseEndsHour = 1e6;
  const ctx = createContext(state, data);
  const moves = (): string[] => viewScene(state, ctx)!.moves.map((m) => m.id);
  const pick = (id: string): void => {
    expect(moves()).toContain(id);
    engine.dispatch({ type: 'choose', choice: moves().indexOf(id) });
  };
  const can = (type: Action['type']) => engine.getActions().find((a) => a.action.type === type);
  return { engine, state, ctx, pick, moves, can };
}
const often = <T>(times: number, run: (seed: string) => T): T[] =>
  Array.from({ length: times }, (_, i) => run(`s${i}`));
const share = (list: boolean[]): number => list.filter(Boolean).length / list.length;

describe('a chase', () => {
  it('can go either way, always ends, and stops the clock while it lasts', () => {
    const away = often(200, (seed) => {
      const { engine, state, ctx, pick } = setup(seed);
      police(state, ctx, 'theft', 'Police.');
      const { hour } = state;
      engine.advance(5);
      expect(state.hour).toBe(hour);
      for (let i = 0; i < 200 && state.scene?.kind === 'chase'; i++) pick('run');
      expect(state.scene?.kind).not.toBe('chase');
      return state.player.law.arrests === 0;
    });
    expect(share(away)).toBeGreaterThan(0.2);
    expect(share(away)).toBeLessThan(0.8);
  });

  it('leaves someone who got away wanted, and someone who was caught charged with running', () => {
    const free = setup();
    police(free.state, free.ctx, 'car_theft', 'Police.');
    free.engine.dispatch({ type: 'chase_over', away: true });
    expect(free.state.player.law).toMatchObject({ arrests: 0, wantedFor: 'car_theft' });
    expect(free.state.events.pending).toBeNull();
    const caught = setup();
    police(caught.state, caught.ctx, 'car_theft', 'Police.');
    caught.engine.dispatch({ type: 'chase_over', away: false });
    expect(caught.state.player.law.charge).toMatchObject({ crime: 'car_theft', ran: true });
    expect(caught.state.scene?.kind).toBe('jail');
  });

  it('goes easier on people who stop', () => {
    const { state, ctx, pick } = setup();
    police(state, ctx, 'theft', 'Police.');
    pick('stop');
    expect(state.player.law.charge!.ran).toBe(false);
  });

  it('cannot be won or lost when there is none', () => {
    const { engine, state } = setup();
    const before = serialize(state);
    engine.dispatch({ type: 'chase_over', away: true });
    engine.dispatch({ type: 'chase_over', away: false });
    expect(serialize(state)).toBe(before);
  });
});

describe('jail', () => {
  it('asks how to spend the days, a few times and not two hundred', () => {
    const { engine, state, ctx, pick } = setup();
    jail(state, ctx, 120);
    let asked = 0;
    for (let i = 0; i < 400 && state.player.law.term; i++) {
      if (state.scene) {
        asked++;
        pick('rest');
      }
      engine.advance(24);
    }
    expect(state.player.law.term).toBeNull();
    expect(asked).toBe(6);
    expect(state.player.law.jailDays).toBe(120);
  });

  it('cannot be walked out of by doing something else', () => {
    const { engine, state, ctx, pick } = setup();
    jail(state, ctx, 30);
    engine.dispatch({ type: 'travel', place: 'park' });
    expect(state.player.place).toBe('police');
    pick('exercise');
    engine.dispatch({ type: 'travel', place: 'park' });
    engine.dispatch({ type: 'steal_car' });
    expect(state.player.place).toBe('police');
    expect(state.player.car).toBeNull();
    // Even if something else ends the stretch, the days are still there.
    state.player.activity = null;
    engine.advance(1);
    expect(state.scene?.kind).toBe('jail');
  });

  it('rewards time spent well', () => {
    const spend = (how: string) => {
      const run = setup();
      jail(run.state, run.ctx, 60);
      const { technical } = run.state.player.skills;
      const { fighting } = run.state.player;
      run.pick(how);
      run.engine.advance(24 * 10);
      return { ...run, technical, fighting };
    };
    const study = spend('study');
    expect(study.state.player.skills.technical).toBeGreaterThan(study.technical);
    const yard = spend('exercise');
    expect(yard.state.player.fighting).toBeGreaterThan(yard.fighting);
    expect(spend('work').state.player.law.term!.left).toBeLessThan(50);
    expect(spend('rest').state.player.law.term!.left).toBe(50);
  });

  it('is very hard to get out of, and the days wait for whoever does', () => {
    const out = often(300, (seed) => {
      const { state, ctx, pick } = setup(seed);
      jail(state, ctx, 60);
      pick('escape');
      if (state.player.law.term) {
        expect(state.player.law.term.left).toBeGreaterThan(60);
        return false;
      }
      expect(state.player.law).toMatchObject({ wanted: 100, wantedFor: 'escape', unserved: 60 });
      arrest(state, ctx, 'escape');
      expect(state.player.law.term!.left).toBe(63);
      return true;
    });
    expect(share(out)).toBeGreaterThan(0.01);
    expect(share(out)).toBeLessThan(0.2);
  });
});

describe('cars', () => {
  it('lose value the moment they are bought, so trading them makes nothing', () => {
    const { engine, state, can } = setup();
    engine.dispatch({ type: 'travel', place: 'car_lot' });
    const before = netWorth(state);
    engine.dispatch({ type: 'buy_car', car: 'sedan' });
    engine.advance(2);
    expect(state.player.car).toMatchObject({ id: 'sedan', stolen: false });
    expect(netWorth(state)).toBeLessThan(before);
    expect(carValue(state)).toBeGreaterThan(0);
    expect(can('steal_car')).toBeUndefined();
    engine.dispatch({ type: 'sell_car' });
    expect(state.player.car).toBeNull();
    expect(netWorth(state)).toBeLessThan(before);
  });

  it('add nothing to what a thief is worth, and are taken away with an arrest', () => {
    const { state, ctx } = setup();
    const before = netWorth(state);
    state.player.car = { id: 'suv', stolen: true, sinceHour: 0, paid: 0 };
    expect(netWorth(state)).toBe(before);
    arrest(state, ctx, 'theft');
    expect(state.player.car).toBeNull();
    expect(state.player.law.charge!.crime).toBe('car_theft');
  });

  it('are found sooner or later when they are stolen', () => {
    const found = often(40, (seed) => {
      const { engine, state } = setup(seed);
      state.player.car = { id: 'suv', stolen: true, sinceHour: 0, paid: 0 };
      for (let day = 0; day < 90 && state.scene?.kind !== 'chase'; day++) {
        state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 90 };
        if (state.events.pending) engine.dispatch({ type: 'choose', choice: 0 });
        engine.advance(24);
      }
      return state.scene?.kind === 'chase';
    });
    expect(share(found)).toBeGreaterThan(0.9);
  });

  it('are not a living for thieves', () => {
    const earned = often(12, (seed) => {
      const { engine, state } = setup(seed);
      const before = netWorth(state);
      for (let i = 0; i < 24 * 120 && !state.ending; i++) {
        state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 90 };
        if (state.events.pending) engine.dispatch({ type: 'choose', choice: 0 });
        else if (!state.player.activity) {
          engine.dispatch({ type: 'travel', place: 'warehouse' });
          engine.dispatch({ type: state.player.car ? 'sell_car' : 'steal_car' });
        }
        engine.advance(1);
      }
      return netWorth(state) - before;
    }).sort((a, b) => a - b);
    expect(earned[6]).toBeLessThan(0);
  });
});

describe('strangers and a name in town', () => {
  it('give little, and less to people they have heard bad things about', () => {
    const given = (reputation: number): number =>
      often(200, (seed) => {
        const { engine, state } = setup(seed);
        state.player.reputation = reputation;
        const before = netWorth(state);
        engine.dispatch({ type: 'ask_money' });
        engine.advance(1);
        return netWorth(state) - before;
      }).reduce((a, b) => a + b, 0) / 200;
    expect(given(90)).toBeGreaterThan(given(10));
    expect(given(90)).toBeLessThan(400);
  });

  it('can only be asked and robbed so often in a day', () => {
    const { engine, state, can } = setup();
    for (let i = 0; i < 4; i++) {
      engine.dispatch({ type: 'ask_money' });
      engine.advance(1);
      state.events.pending = null;
    }
    expect(can('ask_money')!.enabled).toBe(false);
  });

  it('remember a theft, tell the police sometimes, and never lend the same trust again', () => {
    const caught = often(150, (seed) => {
      const { engine, state } = setup(seed);
      const dolores = data.npcs.find((n) => n.schedule.some((s) => s.place === 'shelter'))!;
      const npc = state.npcs[dolores.id]!;
      state.hour += dolores.schedule[0]!.from + 24 - (state.hour % 24);
      engine.dispatch({ type: 'travel', place: dolores.schedule[0]!.place });
      const { trust } = npc;
      const { reputation } = state.player;
      engine.dispatch({ type: 'talk', npc: dolores.id, topic: 'steal' });
      const memory = npc.memories.find((m) => m.kind === 'stole_from');
      if (!memory || memory.weight > -0.7) return null;
      expect(npc.trust).toBeLessThanOrEqual(Math.max(0, trust - 20));
      expect(state.player.reputation).toBeLessThan(reputation);
      expect(state.events.speech?.npc).toBe(dolores.id);
      return state.scene?.kind === 'chase';
    }).filter((x) => x !== null);
    expect(caught.length).toBeGreaterThan(20);
    expect(caught).toContain(true);
    expect(caught).toContain(false);
  });

  it('come round when someone helps out, and forget when nobody does anything', () => {
    const { engine, state } = setup();
    state.player.reputation = 20;
    engine.dispatch({ type: 'travel', place: 'library' });
    engine.dispatch({ type: 'volunteer' });
    engine.advance(3);
    const after = state.player.reputation;
    expect(after).toBeGreaterThan(21);
    engine.advance(24 * 3);
    expect(state.player.reputation).toBeGreaterThan(after);
  });
});

describe('saves from before all this', () => {
  it('open with no car, no term and a plain name, and keep a charge that was open', () => {
    const { state } = setup();
    const old = JSON.parse(serialize(state)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    old['version'] = 3;
    const drop = (from: Record<string, unknown>, ...keys: string[]) =>
      Object.fromEntries(Object.entries(from).filter(([key]) => !keys.includes(key)));
    old['player'] = drop(old['player'], 'reputation', 'car', 'outside');
    old['player']['law'] = drop(old['player']['law'], 'term', 'unserved');
    old['player']['law'].charge = { crime: 'assault', day: 40, selfDefense: true };
    old['player']['activity'] = {
      ...{ type: 'jail', ref: 'jail', label: 'In jail', hoursLeft: 24, hoursTotal: 72 },
    };
    const engine = resumeRun(data, deserialize(JSON.stringify(old)));
    const loaded = engine.getState();
    expect(loaded.player).toMatchObject({ reputation: 50, car: null, outside: false });
    expect(loaded.player.law).toMatchObject({ term: null, unserved: 0 });
    expect(loaded.player.law.charge).toMatchObject({ day: 40, selfDefense: true, ran: false });
    engine.advance(24);
    expect(loaded.player.activity).toBeNull();
    expect(loaded.scene).toBeNull();
  });
});

describe('a name in town and work', () => {
  it('counts when applying for a job', () => {
    const odds = (reputation: number): number => {
      const state = createGame(data, { cityId: 'detroit', seed: 'name' });
      state.player.reputation = reputation;
      const job = data.jobs.find((j) => j.id === 'line_cook')!;
      return applyChance(state, createContext(state, data), job);
    };
    expect(odds(20)).toBeLessThan(odds(50));
    expect(odds(80)).toBeGreaterThan(odds(50));
  });
});
