import { describe, expect, it } from 'vitest';
import { startRun } from '../sim/index.ts';
import type { GameState } from '../sim/core/types.ts';
import { loadGameDataFromDisk } from '../../tools/loadData.ts';
import { nextTip } from './tips.ts';

const data = loadGameDataFromDisk();
const fresh = (): GameState =>
  startRun(data, { seed: 'tips', cityId: 'detroit' }).getState() as GameState;

describe('tips', () => {
  it('starts with how to move, in words that suit the device', () => {
    expect(nextTip(fresh(), data, [], false)?.text).toContain('arrow keys');
    expect(nextTip(fresh(), data, [], true)?.text).toContain('Tap');
  });

  it('never repeats a tip, and stays quiet when none fits', () => {
    expect(nextTip(fresh(), data, ['walk'], false)).toBeNull();
    const state = fresh();
    state.hour = 9;
    expect(nextTip(state, data, ['walk'], false)?.id).toBe('time');
    state.player.needs.food = 12;
    expect(nextTip(state, data, ['walk', 'time'], false)?.id).toBe('why');
  });

  it('explains rooms once the player is in one, and money once there is some', () => {
    const state = fresh();
    state.hour = 9;
    const seen = ['walk', 'time', 'why', 'bed', 'blocked'];
    expect(nextTip(state, data, seen, false)).toBeNull();
    state.player.place = 'diner';
    expect(nextTip(state, data, seen, false)?.id).toBe('inside');
    state.finance.hasBank = true;
    state.finance.bank = 300_000;
    expect(nextTip(state, data, [...seen, 'inside'], false)?.id).toBe('stocks');
    state.finance.bank = 900_000;
    expect(nextTip(state, data, [...seen, 'inside', 'stocks'], false)?.id).toBe('buy');
  });

  it('warns about the night only while there is no home', () => {
    const state = fresh();
    state.hour = 16;
    const seen = ['walk', 'time', 'why'];
    expect(nextTip(state, data, seen, false)?.id).toBe('bed');
    state.player.housing.id = 'studio';
    expect(nextTip(state, data, seen, false)).toBeNull();
  });
});
