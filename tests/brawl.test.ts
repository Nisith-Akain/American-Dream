import { describe, expect, it } from 'vitest';
import { canShoot } from '../src/sim/life/brawlSystem.ts';
import { policeArmed } from '../src/sim/life/law.ts';
import { startRun } from '../src/sim/index.ts';
import type { GameState } from '../src/sim/core/types.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();
const newRun = () => {
  const engine = startRun(data, { seed: 'brawl', cityId: Object.keys(data.cities).sort()[0]! });
  return { engine, state: engine.getState() as GameState };
};

describe('blows on the street', () => {
  it('a shot always brings the police, and they come armed', () => {
    const { engine, state } = newRun();
    const { player } = state;
    player.items.push('handgun');
    player.law.carrying = true;
    engine.dispatch({ type: 'strike', weapon: 'gun', hit: false });
    const { scene } = state;
    expect(scene?.kind).toBe('chase');
    expect(scene?.kind === 'chase' && policeArmed(scene)).toBe(true);
  });

  it('nothing is fired without a gun', () => {
    const { engine, state } = newRun();
    expect(canShoot(state)).toBe(false);
    engine.dispatch({ type: 'strike', weapon: 'gun', hit: true });
    expect(state.scene).toBeNull();
  });

  it('punches get the police sooner or later, unarmed, and are wanted for once', () => {
    const { engine, state } = newRun();
    for (let i = 0; i < 40 && !state.scene; i++) {
      engine.dispatch({ type: 'strike', weapon: 'fist', hit: true, who: 3 });
      expect(state.player.law.wanted).toBeLessThanOrEqual(25);
    }
    const { scene } = state;
    expect(scene?.kind === 'chase' && scene.crime).toBe('assault');
    expect(policeArmed({ crime: 'assault' })).toBe(false);
  });

  it('being beaten down ends in hospital', () => {
    const { engine, state } = newRun();
    for (let i = 0; i < 60 && state.player.collapses.length === 0; i++) {
      engine.dispatch({ type: 'struck', by: 'fist' });
    }
    expect(state.player.collapses.length).toBe(1);
    expect(state.player.place).toBe('clinic');
  });
});
