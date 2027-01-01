/** Saves and settings, kept in this browser only. */
import { deserialize, serialize } from '../sim/core/save.ts';
import type { GameState } from '../sim/core/types.ts';

const SAVE_KEY = 'american-dream.save';
const SETTINGS_KEY = 'american-dream.settings';
const ENDINGS_KEY = 'american-dream.endings';

export interface Settings {
  volume: number;
  music: boolean;
  /** Percent. */
  textSize: number;
  reducedMotion: boolean;
  debug: boolean;
  panelHidden: boolean;
  /** Steps closer to the street than normal, or farther away below 0. Called `zoom` while normal was farther away. */
  closer: number;
  /** The name friends saw last time. */
  friendName: string;
  /** Tips already shown, so nobody reads the same one twice. */
  tips: string[];
  /** Has been through the tutorial, or said they had played before. */
  taught: boolean;
}
const prefersStill = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Storage can be blocked. The game still works, without saving.
  }
}
/** Returns false if the browser refused. */
function write(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function loadSettings(): Settings {
  const defaults: Settings = {
    volume: 0.5,
    music: true,
    textSize: 100,
    reducedMotion: prefersStill(),
    debug: false,
    // The city itself is where things are done. The list is there for whoever prefers one.
    panelHidden: !prefersStill(),
    closer: 0,
    friendName: '',
    tips: [],
    taught: false,
  };
  try {
    const stored = JSON.parse(read(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    return { ...defaults, ...stored };
  } catch {
    return defaults;
  }
}
export const saveSettings = (settings: Settings): boolean =>
  write(SETTINGS_KEY, JSON.stringify(settings));

/** Kept outside the run, because it is about all of them. */
export function endingsFound(): string[] {
  try {
    const stored: unknown = JSON.parse(read(ENDINGS_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
export function addEnding(id: string): string[] {
  const found = endingsFound();
  if (found.includes(id)) return found;
  const next = [...found, id];
  write(ENDINGS_KEY, JSON.stringify(next));
  return next;
}

/** A life in a shared world is kept apart from the one played alone, one for every world. */
const keyOf = (worldId: string | null): string =>
  worldId === null ? SAVE_KEY : `american-dream.world.${worldId}`;
export const saveRun = (state: Readonly<GameState>, worldId: string | null = null): boolean =>
  write(keyOf(worldId), serialize(state));
export const clearRun = (worldId: string | null = null): boolean => write(keyOf(worldId), null);
export function loadRun(worldId: string | null = null): GameState | null {
  const text = read(keyOf(worldId));
  if (text === null) return null;
  try {
    return deserialize(text);
  } catch {
    return null;
  }
}

const SETUP_KEY = 'american-dream:setup';
/** What was chosen on the start screen last time. Read with care: it may be from an older version. */
export function loadSetup(): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(read(SETUP_KEY) ?? 'null');
    return typeof kept === 'object' && kept !== null ? { ...kept } : {};
  } catch {
    return {};
  }
}
export const saveSetup = (setup: object): boolean => write(SETUP_KEY, JSON.stringify(setup));
