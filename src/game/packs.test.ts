import { describe, expect, it } from 'vitest';
import { BLOCKS } from './map.ts';
import { frontOf, packRoomOf, PACKS } from './packs.ts';
import { packProblems } from './packCheck.ts';

describe('the drawings of buildings and rooms', () => {
  it('can all be walked through, used and told apart', () => {
    expect(packProblems(PACKS)).toEqual([]);
    expect(PACKS.flatMap((pack) => pack.rooms).length).toBeGreaterThan(190);
    expect(PACKS.flatMap((pack) => pack.fronts).length).toBeGreaterThan(140);
  });
  it('are nearly all somewhere in the city', () => {
    const all = BLOCKS.flatMap((block) => block.buildings);
    const rooms = new Set(all.flatMap((b) => packRoomOf(b)?.id ?? []));
    const fronts = new Set(all.flatMap((b) => frontOf(b)?.id ?? []));
    expect(rooms.size).toBeGreaterThan(110);
    expect(fronts.size).toBeGreaterThan(110);
  });
});
