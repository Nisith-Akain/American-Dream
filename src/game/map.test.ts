import { afterAll, describe, expect, it } from 'vitest';
import { loadGameData } from '../data/load.ts';
import { HOME_LOTS, PLACE_IDS, WORLD_SIZES, type HousingId } from '../sim/core/types.ts';
import {
  BLOCK_H,
  BLOCK_W,
  BLOCKS,
  branchesOf,
  FAR,
  findPath,
  isWalkable,
  LOTS,
  MAP_H,
  MAP_W,
  nearest,
  placeAt,
  placeInfo,
  PLACES,
  SIZES,
  useMap,
} from './map.ts';
import type { Home } from '../data/schemas/index.ts';
import { FURNITURE_GOODS } from './homes.ts';
import { interiorOf, roomPath, roomWalkable, standFor, type Dwelling } from './rooms.ts';

const data = loadGameData();

describe('city map', () => {
  it('has every place and every home for sale exactly once, with a door people can stand at', () => {
    expect([...PLACES.map((b) => b.id), 'home'].sort()).toEqual([...PLACE_IDS].sort());
    expect(LOTS.map((b) => b.lot).sort()).toEqual([...HOME_LOTS].sort());
    for (const b of PLACES) {
      expect(isWalkable(b.door.x, b.door.y), b.id).toBe(true);
      expect(placeAt(b.door.x, b.door.y), b.id).toBe(b.id);
    }
  });

  it('is a big city where nearly every door that is not a house opens', () => {
    const all = BLOCKS.flatMap((block) => block.buildings);
    expect(BLOCKS.length).toBeGreaterThanOrEqual(10 * 80);
    expect(all.filter((b) => b.id !== null).length).toBeGreaterThan(1000);
    for (const b of all) {
      if (b.shape !== 'house') expect(b.id, `${b.shape} at ${b.x},${b.y}`).not.toBeNull();
      if (b.id) expect(placeAt(b.door.x, b.door.y), b.name).toBe(b.id);
    }
  });

  it('connects every building in the city to the park', () => {
    const { door } = placeInfo('park');
    const reached = new Set<number>([door.y * MAP_W + door.x]);
    for (const at of reached) {
      for (const step of [1, -1, MAP_W, -MAP_W]) {
        const next = at + step;
        const x = next % MAP_W;
        if (Math.abs(x - (at % MAP_W)) > 1 || !isWalkable(x, Math.floor(next / MAP_W))) continue;
        reached.add(next);
      }
    }
    for (const b of BLOCKS.flatMap((block) => block.buildings)) {
      expect(reached.has(b.door.y * MAP_W + b.door.x), `${b.name} at ${b.x},${b.y}`).toBe(true);
    }
  });

  it('finds the closest one of a kind, and a way to it', () => {
    let far = 0;
    for (let i = 0; i < 200; i++) {
      const block = BLOCKS[(i * 7919) % BLOCKS.length]!;
      const from = { x: block.col * BLOCK_W + 10, y: block.row * BLOCK_H + 8 };
      const kind = (['diner', 'market', 'cafe', 'offices'] as const)[i % 4]!;
      const found = nearest(kind, from);
      const away = Math.abs(found.door.x - from.x) + Math.abs(found.door.y - from.y);
      for (const b of branchesOf(kind)) {
        expect(Math.abs(b.door.x - from.x) + Math.abs(b.door.y - from.y)).toBeGreaterThanOrEqual(
          away,
        );
      }
      if (away > FAR) {
        far++;
        continue;
      }
      if (away === 0) continue;
      const path = findPath(from, found.door);
      expect(path.at(-1)).toEqual(found.door);
      expect(path.every((c) => isWalkable(c.x, c.y))).toBe(true);
    }
    expect(far).toBeLessThan(10);
  });

  it('only calls a house home when it is the one the player owns', () => {
    const { door } = placeInfo('home', 'lot_5');
    expect(placeAt(door.x, door.y)).toBeNull();
    expect(placeAt(door.x, door.y, 'lot_4')).toBeNull();
    expect(placeAt(door.x, door.y, 'lot_5')).toBe('home');
  });

  it('refuses to walk into walls', () => {
    const shelter = placeInfo('shelter');
    expect(findPath(shelter.door, { x: shelter.x + 1, y: shelter.y + 1 })).toEqual([]);
  });
});

describe('interiors', () => {
  const everything = Object.values(FURNITURE_GOODS).flat();
  const flat = (housing: HousingId): Dwelling => ({
    ...{ homeId: null, kind: null, goods: everything },
    housing,
  });
  const owner = (home: Home, goods: readonly string[]): Dwelling => ({
    ...{ homeId: home.id, kind: home.kind, housing: 'owned', goods },
  });
  const rooms = [
    ...PLACE_IDS.filter((id) => id !== 'home').map((id) => [id, interiorOf(id)] as const),
    ...data.homes.map((home) => [home.id, interiorOf('home', owner(home, everything))] as const),
    ...data.homes.map((home) => [`empty ${home.id}`, interiorOf('home', owner(home, []))] as const),
    ...(['couch', 'shared_room', 'studio', 'one_bedroom'] as const).map(
      (id) => [id, interiorOf('apartments', flat(id))] as const,
    ),
    ['motel room', interiorOf('motel', flat('motel'))] as const,
    ['cell', interiorOf('police', undefined, true)] as const,
  ].filter(([id]) => id !== 'park' && id !== 'bus_stop');

  it.each(rooms)('%s has a way in, and visitors can be walked up to', (_, inside) => {
    expect(inside).not.toBeNull();
    const { door, room, w } = inside!;
    for (const row of room.plan) expect(row, row).toHaveLength(w - 2);
    expect(roomWalkable(inside!, door.x, door.y)).toBe(true);
    expect(roomPath(inside!, door, { x: door.x, y: door.y + 1 })).toHaveLength(1);
    expect(inside!.visitors.length).toBeGreaterThan(0);
    for (const spot of inside!.visitors) {
      if (spot.x === door.x && spot.y === door.y) continue;
      expect(roomPath(inside!, door, spot).at(-1)).toEqual(spot);
    }
  });

  it.each(rooms)('%s has furniture that can be reached', (name, inside) => {
    const reached = inside!.fixtures.filter((f) => standFor(inside!, f, inside!.door));
    const needed = name === 'cell' ? 'B' : 'CDTBMSKFVEGYHtQA';
    for (const letter of new Set(inside!.fixtures.map((f) => f.letter))) {
      if (!needed.includes(letter)) continue;
      expect(
        reached.some((f) => f.letter === letter),
        `${letter} in ${name}`,
      ).toBe(true);
    }
  });

  it('gives every home a plan of its own, with a bed for each bedroom, a stove and a shower', () => {
    const plans = data.homes.map((home) => interiorOf('home', owner(home, everything))!);
    expect(new Set(plans.map(({ room }) => room.plan.join('/'))).size).toBe(data.homes.length);
    for (const [i, inside] of plans.entries()) {
      const home = data.homes[i]!;
      const count = (letter: string): number =>
        inside.fixtures.filter((f) => f.letter === letter && standFor(inside, f, inside.door))
          .length;
      expect(count('B'), home.id).toBe(home.bedrooms);
      expect(count('F'), home.id).toBeGreaterThan(0);
      expect(count('H'), home.id).toBeGreaterThan(0);
    }
  });

  it('shows furniture once it has been bought', () => {
    const home = data.homes[0]!;
    const has = (goods: string[]): boolean =>
      interiorOf('home', owner(home, goods))!.fixtures.some((f) => f.letter === 'Q');
    expect(has([])).toBe(false);
    expect(has(['tv'])).toBe(true);
  });
});

describe('worlds of every size', () => {
  afterAll(() => useMap('city'));
  it.each(WORLD_SIZES)('%s has every place and home, all reachable on foot', (size) => {
    useMap(size);
    expect(BLOCKS).toHaveLength(SIZES[size].cols * SIZES[size].rows);
    expect([...PLACES.map((b) => b.id), 'home'].sort()).toEqual([...PLACE_IDS].sort());
    expect(LOTS.map((b) => b.lot).sort()).toEqual([...HOME_LOTS].sort());
    const { door } = placeInfo('park');
    const reached = new Uint8Array(MAP_W * MAP_H);
    const queue = [door.y * MAP_W + door.x];
    for (const at of queue) {
      for (const step of [1, -1, MAP_W, -MAP_W]) {
        const next = at + step;
        const x = next % MAP_W;
        if (Math.abs(x - (at % MAP_W)) > 1 || !isWalkable(x, Math.floor(next / MAP_W))) continue;
        if (reached[next] === 1) continue;
        reached[next] = 1;
        queue.push(next);
      }
    }
    const shut = BLOCKS.flatMap((block) => block.buildings).filter(
      (b) => reached[b.door.y * MAP_W + b.door.x] !== 1,
    );
    expect(shut).toEqual([]);
    expect(findPath(door, placeInfo('diner').door).length).toBeGreaterThan(0);
  });
  it('keeps the same middle, however much is around it', () => {
    const middle = (): string => {
      const { x, y } = placeInfo('park');
      return JSON.stringify(PLACES.map((b) => [b.id, b.x - x, b.y - y, b.variant]));
    };
    useMap('city');
    const usual = middle();
    for (const size of WORLD_SIZES) {
      useMap(size);
      expect(middle(), size).toBe(usual);
    }
  });
});
