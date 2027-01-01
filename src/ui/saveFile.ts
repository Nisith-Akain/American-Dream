/** Taking a run out of this browser as a file, and bringing one back. */
import type { GameData } from '../data/schemas/index.ts';
import { PLAYER_LOOKS } from '../game/art.ts';
import { dayOf } from '../sim/core/clock.ts';
import { resumeRun } from '../sim/index.ts';
import { deserialize, serialize } from '../sim/core/save.ts';
import type { GameState } from '../sim/core/types.ts';
import type { World, WorldFile } from '../net/protocol.ts';

/** Far more than five years of play makes. */
const LARGEST = 5_000_000;

export const saveFileName = (state: Readonly<GameState>): string =>
  `american-dream-${state.cityId}-day-${dayOf(state.hour) + 1}.json`;

/** Reads the text of a save file. Anyone can edit one, so it is checked before it is played. */
export function readSaveFile(data: GameData, text: string): GameState {
  if (text.length > LARGEST) throw new Error('This file is too large to be a save.');
  const state = deserialize(text);
  if (!Object.hasOwn(data.cities, state.cityId)) {
    throw new Error('This save is from a city that this game does not have.');
  }
  if (state.ending) throw new Error('This run has already ended.');
  try {
    if (!PLAYER_LOOKS[state.player.sprite]) throw new Error('No such look.');
    resumeRun(data, structuredClone(state)).getActions();
  } catch {
    throw new Error('This save file is damaged.');
  }
  return state;
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadSave = (state: Readonly<GameState>): void =>
  download(saveFileName(state), serialize(state));
/** The city, its size and its luck, with this player's life in it. Enough to go on without the host. */
export function downloadWorld(
  { name, cityId, seed, size }: World,
  state: Readonly<GameState>,
): void {
  const file: WorldFile = {
    ...{ game: 'american-dream-world', v: 1 },
    ...{ world: { name, cityId, seed, size }, life: serialize(state) },
  };
  const plain =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'world';
  download(`${plain}.dream`, JSON.stringify(file));
}

/** Asks for a file and hands over its text. Nothing happens if the player backs out. */
export function pickSaveFile(onText: (text: string) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    // An oversized file is not read at all; the empty text is then turned down like any bad file.
    void (file.size > LARGEST ? Promise.resolve('') : file.text()).then(onText);
  });
  input.click();
}
