import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../data/load.ts';
import { resumeRun } from '../index.ts';
import { createGame } from './newGame.ts';
import type { Difficulty } from './types.ts';

const data = loadGameData();
/** Food left after six hours of waiting. */
function fed(difficulty: Difficulty): number {
  const state = createGame(data, { cityId: 'detroit', seed: 'level', name: 'Sam', sprite: 0 });
  const engine = resumeRun(data, state);
  engine.dispatch({ type: 'set_difficulty', difficulty });
  engine.dispatch({ type: 'wait', hours: 6 });
  engine.advance(6);
  return engine.getState().player.needs.food;
}

describe('difficulty', () => {
  it('runs needs down slower on easy and faster on hard', () => {
    expect(fed('easy')).toBeGreaterThan(fed('normal'));
    expect(fed('normal')).toBeGreaterThan(fed('hard'));
  });
});
