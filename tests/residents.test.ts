import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data/load.ts';
import { DISTRICT_NAMES, homeOfResident, NEIGHBORS } from '../src/game/map.ts';
import { createContext } from '../src/sim/core/context.ts';
import { createGame } from '../src/sim/core/newGame.ts';
import { migrate } from '../src/sim/core/save.ts';
import type { GameState } from '../src/sim/core/types.ts';
import { resumeRun } from '../src/sim/index.ts';
import { FACES, faceOf, knownAs, personOf, remember } from '../src/sim/life/residents.ts';

const data = loadGameData();
const TOTAL = DISTRICT_NAMES.length * NEIGHBORS;
function noon(seed = 'people', cash = 100_000): GameState {
  const state = createGame(data, { cityId: 'phoenix', seed });
  state.hour = 36;
  state.finance.cash = cash;
  state.player.needs = { food: 90, sleep: 90, health: 90, hygiene: 90, calm: 50 };
  return state;
}
/** Lets days pass without anything else getting in the way. */
function nextDay(state: GameState): void {
  state.hour += 24;
  state.events.pending = null;
  state.scene = null;
  state.player.activity = null;
}

describe('people in the street', () => {
  it('has well over a thousand of them, who stay the same person', () => {
    expect(TOTAL).toBeGreaterThan(1500);
    const state = noon();
    const ctx = createContext(state, data);
    const names = new Set<string>();
    for (let who = 0; who < TOTAL; who++) {
      const person = personOf(state, ctx, who);
      expect(person).toEqual(personOf(state, ctx, who));
      expect(person.look).toBe(FACES[faceOf(who)]);
      expect(DISTRICT_NAMES).toContain(homeOfResident(who));
      names.add(person.name);
    }
    expect(names.size).toBeGreaterThan(TOTAL * 0.8);
    expect(state.known).toEqual({});
  });

  it('turns a stranger into a friend by talking, once a day', () => {
    const state = noon();
    const engine = resumeRun(data, state);
    for (let day = 0; day < 12; day++) {
      const before = knownAs(state, 7).talks;
      for (let i = 0; i < 3; i++) {
        engine.dispatch({ type: 'chat', who: 7 });
        engine.advance(1);
      }
      expect(knownAs(state, 7).talks - before).toBeLessThanOrEqual(1);
      nextDay(state);
    }
    expect(knownAs(state, 7).trust).toBeGreaterThan(75);
    expect(knownAs(state, 8).trust).toBe(50);
  });

  it('remembers being robbed, and stays away from then on', () => {
    const state = noon();
    const engine = resumeRun(data, state);
    engine.dispatch({ type: 'rob', who: 3 });
    expect(knownAs(state, 3)).toMatchObject({ note: 'robbed', trust: 0 });
    expect(state.events.pending?.stranger?.name).toBe(
      personOf(state, createContext(state, data), 3).name,
    );
    nextDay(state);
    engine.dispatch({ type: 'chat', who: 3 });
    expect(state.player.activity).toBeNull();
    engine.dispatch({ type: 'ask_money', who: 3 });
    expect(state.player.activity).toBeNull();
  });

  it('makes friends more generous than strangers, but not a living', () => {
    const asked = (trust: number): number => {
      let sum = 0;
      for (let i = 0; i < 150; i++) {
        const state = noon(`ask${i}`, 0);
        remember(state, 5, trust);
        const engine = resumeRun(data, state);
        engine.dispatch({ type: 'ask_money', who: 5 });
        engine.advance(1);
        sum += state.finance.cash;
      }
      return sum / 150;
    };
    const friend = asked(45);
    expect(friend).toBeGreaterThan(asked(0));
    // Less than an hour of the worst paid work.
    expect(friend).toBeLessThan(700);
  });

  it('gives for a smile once a day, and lets go of people it has not seen for long', () => {
    const state = noon();
    const engine = resumeRun(data, state);
    for (let i = 0; i < 5; i++) engine.dispatch({ type: 'give', who: 1 });
    expect(knownAs(state, 1).trust).toBe(56);
    for (let who = 0; who < 600; who++) remember(state, who, who === 2 ? -50 : 1);
    expect(Object.keys(state.known).length).toBeLessThanOrEqual(250);
    expect(state.known[2]).toBeDefined();
  });

  it('opens a save from before anyone was known', () => {
    const old = structuredClone(noon()) as unknown as Record<string, unknown>;
    const save = Object.fromEntries(Object.entries(old).filter(([key]) => key !== 'known'));
    expect(migrate({ ...save, version: 5 }).known).toEqual({});
  });
});
