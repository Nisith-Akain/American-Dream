/** What a drawing in packs/ has to be before the city uses it. Used by the tests and tools/packs.ts. */
import { PLACE_IDS, type PlaceId } from '../sim/core/types.ts';
import { type Front, type Pack, type PackRoom } from './fronts.ts';
import { PALETTE } from './palette.ts';
import { insideOf, interiorOf, roomPath, roomWalkable, standFor } from './rooms.ts';

const LETTERS = new Set('.=XNCDTthBMOSKFVEGuv#Y%HIU,~PLQAW');
/** Things a player walks up to and uses. */
const NEEDED = 'CDTBMSKFVEGYHtQA';
const KINDS = new Set<string>([
  ...PLACE_IDS.filter((id) => !['park', 'bus_stop', 'home'].includes(id)),
  'house',
]);

export function roomProblems(one: PackRoom): string[] {
  const bad: string[] = [];
  const say = (text: string): void => void bad.push(`${one.id}: ${text}`);
  const { plan } = one;
  if (!KINDS.has(one.kind)) return [`${one.id}: unknown kind ${one.kind}`];
  for (const color of [one.floor, one.wall, one.accent]) {
    if (!(color in PALETTE) && !/^#[0-9a-f]{6}$/.test(color)) say(`unknown color ${color}`);
  }
  const wide = plan[0]?.length ?? 0;
  if (wide < 10 || wide > 24) say(`${wide} wide, must be 10 to 24`);
  if (plan.length < 6 || plan.length > 12) say(`${plan.length} rows, must be 6 to 12`);
  plan.forEach((row, y) => {
    if (row.length !== wide) say(`row ${y} is ${row.length} wide instead of ${wide}`);
    for (const letter of row)
      if (!LETTERS.has(letter)) say(`row ${y} has unknown letter ${letter}`);
    for (let x = 0; x < row.length; x++) {
      if (row[x] === 'u' && row[x + 1] !== 'v') say(`row ${y}: a car is uv, side by side`);
      if (row[x] === 'v' && row[x - 1] !== 'u') say(`row ${y}: v without its u`);
    }
  });
  if (bad.length > 0) return bad;
  const inside = insideOf(one);
  const { door } = inside;
  if (!roomWalkable(inside, door.x, door.y)) {
    say(`the last row must be open at column ${door.x - 1} (from 0): that is the door`);
    return bad;
  }
  if (inside.visitors.length < 2) say('needs at least 2 N');
  for (const [letter, spots] of [
    ['N', inside.visitors],
    ['X', inside.staff],
  ] as const) {
    for (const spot of spots) {
      const here = spot.x === door.x && spot.y === door.y;
      if (letter === 'N' && !here && roomPath(inside, door, spot).length === 0)
        say(`the N at row ${spot.y - 2}, column ${spot.x - 1} cannot be reached from the door`);
    }
  }
  const reached = new Set(
    inside.fixtures.filter((f) => standFor(inside, f, door)).map((f) => f.letter),
  );
  for (const { letter } of inside.fixtures) {
    if (NEEDED.includes(letter) && !reached.has(letter)) say(`no ${letter} can be reached`);
  }
  // The player can do the same things in every one of a kind.
  const base = one.kind === 'house' ? null : interiorOf(one.kind as PlaceId);
  const wanted = base ? new Set(base.fixtures.map((f) => f.letter)) : new Set('BFTHt');
  const has = new Set(inside.fixtures.map((f) => f.letter));
  for (const letter of wanted) if (!has.has(letter)) say(`every ${one.kind} needs a ${letter}`);
  if (base && base.staff.length > 0 && inside.staff.length === 0) say('needs an X for the staff');
  return [...new Set(bad)];
}

export function frontProblems(one: Front): string[] {
  const bad: string[] = [];
  const say = (text: string): void => void bad.push(`${one.id}: ${text}`);
  if (!KINDS.has(one.kind)) say(`unknown kind ${one.kind}`);
  if (one.w !== 5 && one.w !== 6) return [...bad, `${one.id}: w must be 5 or 6`];
  const wide = one.w * 16;
  const marks = [...one.marks, ...(one.over ?? [])];
  if (marks.length < 12) say(`only ${marks.length} marks, draw at least 12`);
  if (marks.length > 90) say(`${marks.length} marks, at most 90`);
  for (const [paint, x, y, w, h, tone] of marks) {
    if (paint !== 'wall' && paint !== 'sign' && !(paint in PALETTE)) say(`unknown paint ${paint}`);
    if (![x, y, w, h].every(Number.isInteger) || w < 1 || h < 1) say(`bad mark ${paint} ${x},${y}`);
    if (x < 0 || y < -14 || x + w > wide || y + h > 96)
      say(`mark ${paint} ${x},${y},${w},${h} goes outside 0..${wide} by -14..96`);
    if (tone !== undefined && (tone < -0.9 || tone > 0.9)) say(`tone ${tone} is not -0.9 to 0.9`);
  }
  // The city draws the door and its sign here.
  const door = Math.floor(one.w / 2) * 16;
  for (const [x, y, w, h] of one.windows) {
    if (![x, y, w, h].every(Number.isInteger)) say('windows need whole numbers');
    if (x < 1 || y < 1 || x + w > wide - 1 || y + h > 94) say(`window ${x},${y} is outside`);
    if (x < door + 24 && x + w > door - 8 && y + h > 59) say(`window ${x},${y} is behind the door`);
  }
  if (one.windows.length < 1) say('needs a window');
  if (one.kind === 'house') return [...new Set(bad)];
  const filled = new Set<number>();
  for (const [, x, y, w, h] of one.marks) {
    for (let py = Math.max(0, y); py < y + h; py++)
      for (let px = x; px < x + w; px++) filled.add(py * wide + px);
  }
  if (filled.size < wide * 96)
    say('the marks leave holes: start with a roof and a wall behind all');
  return [...new Set(bad)];
}

/** Everything wrong with all of them together. Empty is good. */
export function packProblems(packs: readonly Pack[]): string[] {
  const rooms = packs.flatMap((pack) => pack.rooms);
  const fronts = packs.flatMap((pack) => pack.fronts);
  const bad = [...rooms.flatMap(roomProblems), ...fronts.flatMap(frontProblems)];
  const once = (what: string, id: string, key: string, seen: Map<string, string>): void => {
    const twin = seen.get(key);
    if (twin !== undefined) bad.push(`${id}: same ${what} as ${twin}`);
    else seen.set(key, id);
  };
  const [ids, names, plans, looks] = [0, 0, 0, 0].map(() => new Map<string, string>()) as [
    ...Map<string, string>[],
  ] as [Map<string, string>, Map<string, string>, Map<string, string>, Map<string, string>];
  for (const one of [...rooms, ...fronts]) once('id', one.id, one.id, ids);
  for (const one of rooms) {
    once('name', one.id, one.name, names);
    once('plan', one.id, one.plan.join('/'), plans);
  }
  for (const one of fronts) once('drawing', one.id, JSON.stringify([one.w, one.marks]), looks);
  return bad;
}
