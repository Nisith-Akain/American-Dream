import type { Difficulty } from '../sim/core/types.ts';

export const DIFFICULTY_NAMES: Record<Difficulty, string> = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
};
export const DIFFICULTY_NOTES: Record<Difficulty, string> = {
  easy: 'you tire and go hungry half as fast',
  normal: 'the game as designed',
  hard: 'everything wears down faster',
};
