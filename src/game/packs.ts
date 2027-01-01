/** Which drawing each building has. The same building looks the same for everybody, every time. */
import civic from './packs/civic.json';
import food from './packs/food.json';
import homes from './packs/homes.json';
import shops from './packs/shops.json';
import works from './packs/works.json';
import type { Front, Pack, PackRoom } from './fronts.ts';
import { placeInfo, type Building } from './map.ts';

export const PACKS = [civic, food, homes, shops, works] as unknown as readonly Pack[];

const group = <T>(all: readonly T[], key: (one: T) => string): Map<string, T[]> => {
  const found = new Map<string, T[]>();
  for (const one of all) {
    const same = found.get(key(one));
    if (same) same.push(one);
    else found.set(key(one), [one]);
  }
  return found;
};
const ROOMS = group<PackRoom>(
  PACKS.flatMap((pack) => pack.rooms),
  (one) => one.kind,
);
const FRONTS = group<Front>(
  PACKS.flatMap((pack) => pack.fronts),
  (one) => `${one.kind} ${one.w}`,
);

/** The best known place of each kind keeps the look it has always had. */
const first = (b: Building): boolean => {
  if (b.id === null || b.id === 'home') return false;
  const known = placeInfo(b.id);
  return known.x === b.x && known.y === b.y;
};
/** Null for the plain drawing, which stays one of the choices. */
export function frontOf(b: Building): Front | null {
  if (b.lot !== null || b.shape === 'open' || first(b)) return null;
  const choices = FRONTS.get(`${b.id ?? 'house'} ${b.w}`);
  return choices?.[b.look % (choices.length + 1)] ?? null;
}
export function packRoomOf(b: Building): PackRoom | null {
  if (b.lot !== null || first(b)) return null;
  // Somebody's own home, behind a door that is not a place of the game.
  if (b.id === null) {
    const homes = b.shape === 'house' ? ROOMS.get('house') : undefined;
    return homes?.[(b.look >> 5) % homes.length] ?? null;
  }
  const choices = ROOMS.get(b.id);
  return choices?.[(b.look >> 5) % (choices.length + 1)] ?? null;
}
