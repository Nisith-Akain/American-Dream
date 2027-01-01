/** Draws the city one block at a time, so only the blocks near the player ever exist as pictures. */
import type { PlaceId } from '../sim/core/types.ts';
import { drawFront } from './fronts.ts';
import { frontOf } from './packs.ts';
import { box, shade, speck, type CityTheme, type Ctx2D } from './art.ts';
import { BLOCK_H, BLOCK_W, CORE, PARK_POND, TILE, type Block, type Building } from './map.ts';
import { PALETTE } from './palette.ts';

const P = PALETTE;

function drawTree(c: Ctx2D, kind: CityTheme['tree'], tx: number, ty: number): void {
  const x = tx * TILE;
  const y = ty * TILE;
  c.globalAlpha = 0.22;
  box(c, P.ink, x + 2, y + 13, 13, 3);
  c.globalAlpha = 1;
  if (kind === 'cactus') {
    box(c, P.moss, x + 6, y - 6, 5, 21);
    box(c, P.green, x + 7, y - 6, 2, 21);
    box(c, P.moss, x + 1, y - 1, 3, 7);
    box(c, P.moss, x + 1, y + 4, 6, 3);
    box(c, P.moss, x + 13, y - 3, 3, 7);
    box(c, P.moss, x + 10, y + 2, 6, 3);
    box(c, P.rose, x + 7, y - 7, 2, 1);
  } else if (kind === 'maple') {
    box(c, P.soil, x + 7, y + 6, 3, 9);
    box(c, P.moss, x, y - 6, 16, 12);
    box(c, P.moss, x + 2, y - 9, 12, 17);
    box(c, P.green, x + 2, y - 7, 9, 8);
    box(c, P.mint, x + 4, y - 6, 3, 2);
  } else {
    box(c, P.soil, x + 7, y + 9, 2, 6);
    box(c, P.moss, x + 4, y - 4, 8, 14);
    box(c, P.moss, x + 5, y - 10, 6, 8);
    box(c, P.green, x + 5, y - 8, 3, 15);
  }
}

const SIGN: Partial<Record<PlaceId, string>> = {
  shelter: P.teal,
  county: P.steel,
  clinic: P.red,
  library: P.violet,
  offices: P.blue,
  bank: P.moss,
  labor_office: P.orange,
  diner: P.red,
  loan_shop: P.gold,
  market: P.green,
  motel: P.plum,
  apartments: P.brick,
  realty: P.teal,
  airport: P.blue,
  college: P.violet,
  hospital: P.red,
  cafe: P.clay,
  gym: P.orange,
  mall: P.plum,
  warehouse: P.steel,
  hotel: P.gold,
  tower: P.blue,
  theater: P.red,
  restaurant: P.moss,
  gun_shop: P.soil,
  police: P.blue,
  car_lot: P.orange,
  school: P.gold,
  courthouse: P.steel,
  fire_station: P.red,
  pharmacy: P.green,
  laundromat: P.sky,
  post_office: P.blue,
  gas_station: P.orange,
  garage: P.steel,
  barber: P.red,
  museum: P.violet,
  stadium: P.green,
  nightclub: P.plum,
  factory: P.slate,
  port: P.teal,
  radio: P.rose,
  farm: P.moss,
};
/** Doors of buildings that are not places, by variant. */
const DOORS = [P.soil, P.steel, P.moss, P.brick, P.plum] as const;

/** A tiny picture above each door, so places can be told apart without reading or colour. */
export const ICONS: Partial<Record<PlaceId, readonly string[]>> = {
  shelter: ['.......', '#......', '#.#####', '#######', '#.....#'],
  county: ['..###..', '.#####.', '#######', '.#.#.#.', '#######'],
  clinic: ['...#...', '...#...', '.#####.', '...#...', '...#...'],
  library: ['##...##', '#.#.#.#', '#..#..#', '#..#..#', '###.###'],
  offices: ['..###..', '#######', '#######', '###.###', '#######'],
  bank: ['..###..', '.#.#...', '..###..', '...#.#.', '..###..'],
  labor_office: ['.####..', '.####..', '..#....', '..#....', '..#....'],
  diner: ['#.#..#.', '#.#.##.', '###.##.', '.#...#.', '.#...#.'],
  loan_shop: ['#....#.', '....#..', '...#...', '..#....', '.#....#'],
  market: ['#......', '#######', '.#####.', '.#####.', '..#..#.'],
  motel: ['..##...', '.##....', '.##....', '..##.#.', '...##..'],
  apartments: ['.##....', '#..#...', '#..####', '.##..##', '.......'],
  realty: ['...#...', '..###..', '.#####.', '..#.#..', '..###..'],
  airport: ['...#...', '...#...', '#######', '...#...', '..###..'],
  college: ['...#...', '.#####.', '#######', '.#####.', '..###..'],
  hospital: ['#..#..#', '#..#..#', '#######', '#..#..#', '#..#..#'],
  cafe: ['.#.#...', '######.', '#####.#', '######.', '.####..'],
  gym: ['#.....#', '##...##', '#######', '##...##', '#.....#'],
  mall: ['..###..', '.#...#.', '#######', '#######', '#######'],
  warehouse: ['#######', '#..#..#', '#######', '#..#..#', '#######'],
  hotel: ['#.....#', '#......', '###.###', '#######', '#.....#'],
  tower: ['...#...', '..###..', '..#.#..', '..###..', '..#.#..'],
  theater: ['#.#.#.#', '#######', '#.....#', '#.....#', '#######'],
  gun_shop: ['.......', '######.', '######.', '##.#...', '##.....'],
  police: ['...#...', '#######', '.#####.', '..###..', '.##.##.'],
  car_lot: ['.......', '..###..', '.#####.', '#######', '.#...#.'],
  school: ['...##..', '...##..', '...#...', '.#####.', '#######'],
  courthouse: ['#######', '#.###.#', '...#...', '...#...', '.#####.'],
  fire_station: ['...#...', '..##...', '.####..', '.#####.', '..###..'],
  pharmacy: ['.##....', '####...', '.#####.', '...####', '....##.'],
  laundromat: ['#######', '#..#..#', '#.###.#', '#..#..#', '#######'],
  post_office: ['#######', '##...##', '#.#.#.#', '#..#..#', '#######'],
  gas_station: ['####...', '#..#.#.', '####..#', '####..#', '#####.#'],
  garage: ['.....##', '.....#.', '..####.', '.###...', '##.....'],
  barber: ['#...#..', '.#.#...', '..#....', '.#.#...', '##.##..'],
  museum: ['...#...', '.#####.', '.#.#.#.', '.#.#.#.', '#######'],
  stadium: ['..###..', '.#...#.', '#.....#', '.#...#.', '..###..'],
  nightclub: ['...####', '...#..#', '...#..#', '.###.##', '.##..##'],
  factory: ['....#.#', '....#.#', '#.#.#.#', '#######', '#######'],
  port: ['...#...', '..###..', '...#...', '#..#..#', '.#####.'],
  radio: ['#..#..#', '#.###.#', '...#...', '..###..', '.#...#.'],
  farm: ['...#...', '.#.#.#.', '..###..', '.#.#.#.', '...#...'],
  restaurant: ['#.#.##.', '#.#.##.', '###.##.', '.#..#..', '.#..#..'],
};

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
function windowsOf(b: Building): Box[] {
  const list: Box[] = [];
  const x = b.x * TILE;
  const front = frontOf(b);
  if (front)
    return front.windows.map(([wx, wy, w, h]) => ({ x: x + wx, y: b.y * TILE + wy, w, h }));
  const right = x + b.w * TILE;
  const bottom = (b.y + b.h) * TILE;
  const doorX = b.door.x * TILE;
  const clear = (wx: number, ww: number): boolean => wx + ww < doorX - 10 || wx > doorX + 26;
  if (b.shape === 'shop') {
    for (const wx of [x + 6, right - 28]) {
      if (clear(wx, 22)) list.push({ x: wx, y: bottom - 25, w: 22, h: 14 });
    }
    return list;
  }
  if (b.shape === 'factory') {
    for (let wx = x + 6; wx < right - 14; wx += 18) {
      list.push({ x: wx, y: bottom - 52, w: 13, h: 7 });
    }
    return list;
  }
  if (b.shape === 'house') {
    for (const wx of [x + 14, right - 28]) {
      if (clear(wx, 14)) list.push({ x: wx, y: bottom - 27, w: 14, h: 11 });
    }
    return list;
  }
  for (let wx = x + 7; wx < right - 12; wx += 15) {
    if (clear(wx, 8)) list.push({ x: wx, y: bottom - 24, w: 8, h: 10 });
    if (b.shape === 'tall') {
      list.push({ x: wx, y: bottom - 60, w: 8, h: 10 });
      list.push({ x: wx, y: bottom - 76, w: 8, h: 10 });
      if (clear(wx, 8)) list.push({ x: wx, y: bottom - 42, w: 8, h: 10 });
    } else if (clear(wx, 8)) list.push({ x: wx, y: bottom - 46, w: 8, h: 9 });
  }
  return list;
}

function drawYard(c: Ctx2D, theme: CityTheme, b: Building): void {
  const x = b.x * TILE;
  const y = b.y * TILE;
  const w = b.w * TILE;
  const h = b.h * TILE;
  // The yard, then a pitched roof over a low front
  box(c, theme.grass, x, y, w, h);
  for (let i = 0; i < 26; i++) {
    const gx = Math.floor(speck(b.x, i, 5) * (w - 3));
    const gy = Math.floor(speck(b.y, i, 6) * (h - 3));
    box(c, theme.grassSpeck, x + gx, y + gy, 1, 2);
  }
}
function drawHouse(c: Ctx2D, theme: CityTheme, b: Building, wall: string): void {
  const x = b.x * TILE;
  const y = b.y * TILE;
  const w = b.w * TILE;
  const h = b.h * TILE;
  drawYard(c, theme, b);
  const top = y + 14;
  const eaves = y + h - 40;
  c.globalAlpha = 0.2;
  box(c, P.ink, x + 9, y + h - 6, w - 14, 4);
  c.globalAlpha = 1;
  box(c, wall, x + 8, eaves, w - 16, h - (eaves - y) - 5);
  box(c, shade(wall, -0.2), x + 8, y + h - 9, w - 16, 4);
  const roof = [P.brick, P.steel, P.soil, P.slate, P.plum][b.variant]!;
  for (let i = 0; i < eaves - top + 4; i++) {
    const inset = Math.max(4, 16 - Math.floor(i / 2));
    box(c, i % 6 === 5 ? shade(roof, -0.25) : roof, x + inset, top + i, w - inset * 2, 1);
  }
  box(c, shade(roof, -0.45), x + 4, eaves + 3, w - 8, 2);
  box(c, shade(roof, -0.35), x + w - 30, top - 6, 8, 14);
  // Path to the door
  box(c, theme.sidewalk, b.door.x * TILE + 2, y + h - 6, 12, 6);
}

function drawDoor(c: Ctx2D, b: Building, sign: string): void {
  const lift = b.shape === 'house' ? 5 : 0;
  const dx = b.door.x * TILE + 1;
  const dy = (b.y + b.h) * TILE - 21 - lift;
  box(c, shade(sign, -0.45), dx - 1, dy - 1, 16, 22);
  box(c, shade(sign, -0.15), dx + 1, dy + 1, 12, 20);
  box(c, P.steel, dx + 3, dy + 3, 8, 7);
  box(c, P.gold, dx + 11, dy + 12, 1, 2);
}

function drawBuilding(c: Ctx2D, theme: CityTheme, b: Building): void {
  const x = b.x * TILE;
  const y = b.y * TILE;
  const w = b.w * TILE;
  const h = b.h * TILE;
  const wall = theme.walls[(b.variant + b.x) % theme.walls.length]!;
  const sign = (b.id && SIGN[b.id]) ?? DOORS[b.variant]!;
  const front = frontOf(b);
  if (front) {
    if (b.shape === 'house') drawYard(c, theme, b);
    else {
      c.globalAlpha = 0.2;
      box(c, P.ink, x + 3, y + h, w - 2, 4);
      c.globalAlpha = 1;
    }
    drawFront(c, front, x, y, wall, sign);
  } else if (b.shape === 'house') drawHouse(c, theme, b, wall);
  else {
    const roof = b.shape === 'tall' ? 14 : 30;
    c.globalAlpha = 0.2;
    box(c, P.ink, x + 3, y + h, w - 2, 4);
    c.globalAlpha = 1;
    // Roof seen from above, then the front wall
    box(c, shade(wall, -0.45), x, y, w, roof);
    box(c, shade(wall, -0.3), x + 2, y + 2, w - 4, roof - 4);
    box(c, shade(wall, -0.5), x + 6, y + 5, 10, Math.max(4, roof - 14));
    if (b.shape !== 'tall') box(c, shade(wall, -0.5), x + w - 24, y + 8, 14, 9);
    box(c, wall, x, y + roof, w, h - roof);
    box(c, shade(wall, 0.22), x, y + roof, w, 2);
    box(c, shade(wall, -0.18), x, y + h - 4, w, 4);
    if (b.shape === 'factory') {
      for (let i = x + 4; i < x + w; i += 8)
        box(c, shade(wall, -0.12), i, y + roof + 2, 1, h - roof - 6);
    } else if (wall !== P.paper) {
      // A few courses of brick, so walls are not flat
      for (let by = y + roof + 6; by < y + h - 6; by += 8) {
        for (let bx = x + ((by / 8) % 2 === 0 ? 3 : 9); bx < x + w - 6; bx += 14) {
          box(c, shade(wall, -0.1), bx, by, 5, 1);
        }
      }
    }
  }
  for (const { x: wx, y: wy, w: ww, h: wh } of front ? [] : windowsOf(b)) {
    box(c, shade(wall, -0.35), wx - 1, wy - 1, ww + 2, wh + 2);
    box(c, P.steel, wx, wy, ww, wh);
    box(c, P.sky, wx, wy, ww, Math.ceil(wh / 3));
    if (ww > 8) box(c, shade(wall, -0.35), wx + Math.floor(ww / 2), wy, 1, wh);
  }
  drawDoor(c, b, sign);
  const dx = b.door.x * TILE + 1;
  const dy = y + h - 21;
  if (b.lot) {
    // A sign in the yard
    box(c, P.soil, x + 4, y + h - 16, 2, 14);
    box(c, P.teal, x + 1, y + h - 24, 14, 9);
    box(c, P.paper, x + 3, y + h - 22, 10, 2);
    box(c, P.paper, x + 3, y + h - 19, 7, 1);
  }
  const icon = b.id && ICONS[b.id];
  if (icon) {
    // Awning with the place's colour and icon
    box(c, shade(sign, -0.4), dx - 9, dy - 15, 32, 13);
    box(c, sign, dx - 8, dy - 14, 30, 11);
    const ink = sign === P.gold || sign === P.orange ? P.ink : P.paper;
    icon.forEach((row, iy) => {
      for (let ix = 0; ix < row.length; ix++) {
        if (row[ix] === '#') box(c, ink, dx + 3 + ix, dy - 11 + iy, 1, 1);
      }
    });
  } else if (b.shape === 'shop') box(c, sign, dx - 8, dy - 9, 30, 6);
}

const LEFT = (block: Block): number => block.col * BLOCK_W * TILE;
const TOP = (block: Block): number => block.row * BLOCK_H * TILE;
const ROAD_X = 21 * TILE;

function drawGround(c: Ctx2D, theme: CityTheme, block: Block): void {
  const x0 = LEFT(block);
  const y0 = TOP(block);
  const w = BLOCK_W * TILE;
  const h = BLOCK_H * TILE;
  box(c, theme.ground, x0, y0, w, h);
  for (let y = 0; y < BLOCK_H * 4; y++) {
    for (let x = 0; x < BLOCK_W * 4; x++) {
      const gx = block.col * BLOCK_W * 4 + x;
      const gy = block.row * BLOCK_H * 4 + y;
      if (speck(gx, gy, 1) < 0.05) box(c, theme.groundSpeck, gx * 4 + 1, gy * 4 + 2, 2, 1);
    }
  }
  if (block.ground === 'water') {
    const wy = y0 + 2 * TILE;
    box(c, P.steel, x0, wy, w, 6 * TILE);
    box(c, P.blue, x0, wy + 5, w, 6 * TILE - 8);
    for (let i = 0; i < 26; i++) {
      const rx = Math.floor(speck(block.col, i, 8) * 40) * 9;
      const ry = Math.floor(speck(block.col, i, 9) * 20) * 4;
      box(c, P.sky, x0 + rx, wy + 9 + ry, 8 + (i % 4) * 5, 1);
    }
  }
  if (block.ground === 'field') {
    // Rows of whatever grows here this year
    const crop = [P.green, P.gold, P.mint, P.moss][Math.floor(speck(block.col, block.row, 4) * 4)]!;
    box(c, P.soil, x0 + TILE, y0 + 2 * TILE, 18 * TILE, 6 * TILE - 4);
    for (let y = 0; y < 11; y++) {
      for (let x = 0; x < 35; x++) {
        const tall = speck(x + block.col * 40, y + block.row * 12, 6);
        if (tall < 0.08) continue;
        const h = 3 + Math.floor(tall * 4);
        box(c, crop, x0 + TILE + 4 + x * 8, y0 + 2 * TILE + 9 - h + y * 8, 4, h);
        box(c, P.moss, x0 + TILE + 5 + x * 8, y0 + 2 * TILE + 9 + y * 8, 2, 1);
      }
    }
  }
  if (block.ground === 'runway' && block.buildings.length === 0) {
    box(c, P.stone, x0, y0 + 2 * TILE, 20 * TILE, 6 * TILE);
    for (let i = 0; i < 8; i++) box(c, P.paper, x0 + 10 + i * 40, y0 + 5 * TILE - 2, 22, 3);
    // A plane waiting for someone who saved up
    const px = x0 + 7 * TILE;
    const py = y0 + 3 * TILE + 4;
    box(c, P.paper, px, py + 12, 74, 11);
    box(c, P.mist, px, py + 20, 74, 3);
    box(c, P.steel, px + 26, py - 6, 14, 20);
    box(c, P.steel, px + 26, py + 22, 14, 18);
    box(c, P.blue, px, py + 2, 9, 12);
    for (let i = 0; i < 7; i++) box(c, P.steel, px + 16 + i * 7, py + 15, 3, 3);
  }
  const walk = (x: number, y: number, ww: number, hh: number): void => {
    box(c, theme.sidewalk, x, y, ww * TILE, hh * TILE);
    c.globalAlpha = 0.18;
    for (let i = 0; i < ww; i++) box(c, P.ink, x + i * TILE, y, 1, hh * TILE);
    for (let i = 0; i < hh; i++) box(c, P.ink, x, y + i * TILE, ww * TILE, 1);
    c.globalAlpha = 1;
  };
  if (block.row > 0) walk(x0, y0 + TILE, BLOCK_W, 1);
  walk(x0, y0 + 8 * TILE, BLOCK_W, 1);
  walk(x0 + 20 * TILE, y0, 1, BLOCK_H);
  // The road below this block takes rows 9, 10 and the first row of the block under it.
  const asphalt = P.slate;
  box(c, asphalt, x0, y0 + 9 * TILE, w, 2 * TILE);
  if (block.row > 0) box(c, asphalt, x0, y0, w, TILE);
  for (let x = 0; x < BLOCK_W; x += 2) box(c, P.gold, x0 + x * TILE + 3, y0 + 10 * TILE + 7, 10, 2);
  box(c, asphalt, x0 + ROAD_X, y0, 3 * TILE, h);
  for (let y = 2; y < 8; y += 2) box(c, P.gold, x0 + ROAD_X + 23, y0 + y * TILE + 3, 2, 10);
  if (block.ground === 'water') {
    // Railings make the road a bridge
    for (const rx of [20 * TILE, 24 * TILE - 2])
      box(c, P.mist, x0 + rx, y0 + 2 * TILE, 2, 6 * TILE);
  }
  // Crossings
  box(c, asphalt, x0 + ROAD_X, y0 + 9 * TILE, 3 * TILE, 2 * TILE);
  for (let i = 0; i < 6; i++) {
    if (block.row > 0) box(c, P.mist, x0 + ROAD_X + 3 + i * 8, y0 + TILE - 6, 4, 14);
    if (i < 4) box(c, P.mist, x0 + 20 * TILE + 2, y0 + 9 * TILE + 2 + i * 8, 14, 4);
  }
}

function drawPark(c: Ctx2D, theme: CityTheme, block: Block): void {
  const x0 = LEFT(block) + TILE;
  const y0 = TOP(block) + 2 * TILE;
  const start = block.col === CORE.col + 3 && block.row === CORE.row + 5;
  const h = start ? 5 : 6;
  box(c, theme.grass, x0, y0, 18 * TILE, h * TILE);
  for (let y = 0; y < h * 4; y++) {
    for (let x = 0; x < 72; x++) {
      if (speck(x + block.col * 90, y + block.row * 90, 7) < 0.12) {
        box(c, theme.grassSpeck, x0 + x * 4 + 1, y0 + y * 4, 1, 2);
      }
    }
  }
  box(c, theme.sidewalk, x0 + 8 * TILE, y0, TILE, h * TILE);
  box(c, theme.sidewalk, x0, y0 + 2 * TILE + 4, 11 * TILE, 8);
  if (start) {
    const { x, y, w, h: ph } = PARK_POND;
    box(c, theme.sidewalk, x * TILE - 2, y * TILE - 2, w * TILE + 4, ph * TILE + 4);
    box(c, P.blue, x * TILE, y * TILE, w * TILE, ph * TILE);
    box(c, P.sky, x * TILE + 5, y * TILE + 6, 16, 1);
    box(c, P.sky, x * TILE + 30, y * TILE + 19, 20, 1);
  }
  // The bench, armrest and all
  const bx = x0 + 6 * TILE;
  const by = y0 + TILE + 6;
  box(c, P.soil, bx, by, 26, 3);
  box(c, P.clay, bx, by + 4, 26, 3);
  box(c, P.ink, bx + 2, by + 7, 2, 4);
  box(c, P.ink, bx + 22, by + 7, 2, 4);
  box(c, P.steel, bx + 12, by + 1, 2, 7);
}

function drawBusStop(c: Ctx2D, b: Building): void {
  const x = b.x * TILE;
  const y = b.y * TILE;
  box(c, P.steel, x, y - 4, 5 * TILE, 4);
  box(c, P.slate, x + 2, y, 3, 26);
  box(c, P.slate, x + 5 * TILE - 5, y, 3, 26);
  c.globalAlpha = 0.45;
  box(c, P.sky, x + 5, y, 5 * TILE - 10, 18);
  c.globalAlpha = 1;
  box(c, P.clay, x + 12, y + 16, 40, 4);
  box(c, P.blue, x + 5 * TILE + 4, y - 14, 12, 12);
  box(c, P.paper, x + 5 * TILE + 6, y - 11, 8, 5);
  box(c, P.steel, x + 5 * TILE + 9, y - 2, 2, 28);
}

function drawLamp(c: Ctx2D, tx: number, ty: number): void {
  const x = tx * TILE + 7;
  const y = ty * TILE;
  box(c, P.ink, x, y - 12, 2, 26);
  box(c, P.ink, x - 2, y - 14, 6, 3);
  box(c, P.gold, x - 1, y - 11, 4, 2);
}

/** The context's origin is the block's own top-left corner. */
export function drawBlock(c: Ctx2D, theme: CityTheme, block: Block): void {
  c.imageSmoothingEnabled = false;
  c.save();
  c.translate(-LEFT(block), -TOP(block));
  drawGround(c, theme, block);
  if (block.ground === 'park') drawPark(c, theme, block);
  for (const b of block.buildings) {
    if (b.id === 'bus_stop') drawBusStop(c, b);
    else if (b.shape !== 'open') drawBuilding(c, theme, b);
  }
  for (const tree of block.trees) drawTree(c, theme.tree, tree.x, tree.y);
  for (const lamp of block.lamps) drawLamp(c, lamp.x, lamp.y);
  c.restore();
}

/** Windows and lamps that glow after dark. Laid over the block with rising opacity. */
export function drawBlockLights(c: Ctx2D, block: Block): void {
  c.save();
  c.translate(-LEFT(block), -TOP(block));
  for (const b of block.buildings) {
    if (b.shape === 'open') continue;
    for (const [i, win] of windowsOf(b).entries()) {
      if (speck(b.x + i, b.y, 3) < 0.3) continue;
      box(c, P.gold, win.x, win.y, win.w, win.h);
      box(c, P.paper, win.x + 1, win.y + 1, Math.max(2, win.w - 4), 2);
    }
    const lift = b.shape === 'house' ? 5 : 0;
    box(c, P.gold, b.door.x * TILE + 4, (b.y + b.h) * TILE - 18 - lift, 8, 7);
  }
  for (const lamp of block.lamps) {
    const x = lamp.x * TILE + 8;
    const y = lamp.y * TILE - 6;
    for (const [radius, alpha] of [
      [44, 0.1],
      [30, 0.14],
      [16, 0.2],
    ] as const) {
      c.globalAlpha = alpha;
      c.fillStyle = P.gold;
      c.beginPath();
      c.arc(x, y + 8, radius, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    box(c, P.paper, x - 2, y - 5, 4, 2);
  }
  c.restore();
}
