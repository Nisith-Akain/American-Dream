/**
 * The demo people play in the browser, made by `npm run build:demo`: the same game in the smallest
 * city, with fewer people and cars in the street.
 */
import type { WorldSize } from './sim/core/types.ts';

export const DEMO = import.meta.env.MODE === 'demo';
/** The city of a life played alone. */
export const SOLO_SIZE: WorldSize = DEMO ? 'town' : 'city';
/** Where the whole game is, seen from the demo. */
export const FULL_GAME = '../';
