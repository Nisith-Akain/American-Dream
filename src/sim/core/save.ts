import { newLaw, SAVE_VERSION } from './newGame.ts';
import type { GameState } from './types.ts';

/** Each entry upgrades a save from that version to the next one. */
const migrations: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {
  // Homes became separate listings. Someone who already owned one keeps it without a listing.
  1: (old) => {
    const player = old['player'] as { housing: Record<string, unknown> };
    return { ...old, player: { ...player, housing: { ...player.housing, homeId: null } } };
  },
  // Shares of single companies, fights and the police.
  2: (old) => ({
    ...old,
    scene: null,
    player: { ...(old['player'] as object), fighting: 10, law: newLaw() },
    finance: { ...(old['finance'] as object), stocks: {} },
    economy: { ...(old['economy'] as object), stocks: {} },
  }),
  // Cars, chases, terms served in stretches, and a name in town.
  3: (old) => {
    const player = old['player'] as { law: Record<string, unknown> };
    const { charge, record } = player.law;
    const reputation = record === 'felony' ? 30 : record === 'misdemeanor' ? 42 : 50;
    const law = {
      ...{ ...player.law, term: null, unserved: 0 },
      charge: charge ? { ...(charge as object), ran: false } : null,
    };
    const scene = old['scene'] as { kind?: string } | null;
    return {
      ...old,
      scene: scene?.kind === 'court' ? { ...scene, ran: false } : scene,
      player: { ...player, law, reputation, car: null, outside: false, otherJobs: [] },
    };
  },
  // Things bought and kept.
  4: (old) => ({ ...old, player: { ...(old['player'] as object), things: {} } }),
  // People met in the street.
  5: (old) => ({ ...old, known: {} }),
  // Stores, more than one car, and money spent on changing the city.
  6: (old) => ({
    ...old,
    player: { ...(old['player'] as object), stores: {}, garage: [] },
    economy: { ...(old['economy'] as object), projects: {} },
  }),
};

export const serialize = (state: Readonly<GameState>): string => JSON.stringify(state);

export function migrate(raw: unknown): GameState {
  if (typeof raw !== 'object' || raw === null || !('version' in raw)) {
    throw new Error('This is not a save file from this game.');
  }
  let save = raw as Record<string, unknown>;
  let version = Number(save['version']);
  if (!Number.isInteger(version) || version < 1) throw new Error('This save file is damaged.');
  if (version > SAVE_VERSION) {
    throw new Error('This save was made by a newer version of the game.');
  }
  while (version < SAVE_VERSION) {
    const step = migrations[version];
    if (!step) throw new Error(`Saves from version ${version} can no longer be opened.`);
    save = { ...step(save), version: ++version };
  }
  for (const key of ['player', 'finance', 'economy', 'npcs', 'events', 'world', 'reasons']) {
    if (typeof save[key] !== 'object' || save[key] === null) {
      throw new Error('This save file is damaged.');
    }
  }
  return save as unknown as GameState;
}

export function deserialize(text: string): GameState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This save file is damaged.');
  }
  return migrate(raw);
}
