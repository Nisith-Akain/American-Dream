import { dayOf } from './clock.ts';
import type { GameState, Rng } from './types.ts';

/** Turns any text seed into a 32-bit starting state. */
export function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Mulberry32. Its whole state is one number kept in the game state. */
export function createRng(store: { rngState: number }): Rng {
  const next = (): number => {
    store.rngState = (store.rngState + 0x6d2b79f5) >>> 0;
    let t = store.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    range: (min, max) => min + next() * (max - min),
    chance: (probability) => next() < probability,
    pick: (items) => {
      if (items.length === 0) throw new Error('rng.pick needs at least one item');
      return items[Math.floor(next() * items.length)]!;
    },
    weighted: (items, weight) => {
      if (items.length === 0) throw new Error('rng.weighted needs at least one item');
      let total = 0;
      for (const item of items) total += Math.max(0, weight(item));
      let roll = next() * total;
      for (const item of items) {
        roll -= Math.max(0, weight(item));
        if (roll < 0) return item;
      }
      return items[items.length - 1]!;
    },
  };
}

/**
 * Luck that belongs to the city and not to one player: the weather, the economy, the stock market.
 * In a shared world it is worked out from the seed and the day alone, so everybody who lives
 * through the same day meets the same one, however differently they got there. Playing alone, it is
 * the player's own luck, as it always was.
 */
export function worldRng(
  state: Readonly<Pick<GameState, 'shared' | 'cityId' | 'seed' | 'hour'>>,
  own: Rng,
  topic: string,
): Rng {
  if (!state.shared) return own;
  const day = dayOf(state.hour);
  return createRng({ rngState: hashSeed(`${state.cityId}:${state.seed}:${topic}:${day}`) });
}
