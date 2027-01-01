import { describe, expect, it } from 'vitest';
import { loadGameData } from '../data/load.ts';
import { createGame } from '../sim/core/newGame.ts';
import { serialize } from '../sim/core/save.ts';
import { readSaveFile, saveFileName } from './saveFile.ts';

const data = loadGameData();
const run = createGame(data, { cityId: 'detroit', seed: 'file', name: 'Sam', sprite: 0 });

describe('save files', () => {
  it('brings back what was taken out', () => {
    expect(readSaveFile(data, serialize(run))).toEqual(run);
    expect(saveFileName(run)).toBe('american-dream-detroit-day-1.json');
  });

  it('turns down files that are not a playable save', () => {
    const bad = [
      '',
      'not json',
      '{}',
      serialize({ ...run, cityId: 'atlantis' }),
      serialize({ ...run, cityId: 'toString' }),
      serialize({ ...run, player: {} as never }),
      serialize({ ...run, player: { ...run.player, sprite: 99 } }),
    ];
    for (const text of bad) expect(() => readSaveFile(data, text), text.slice(0, 40)).toThrow();
  });
});
