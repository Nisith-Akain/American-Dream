import type { HomeLot, PlaceId, WorldSize } from '../sim/core/types.ts';

/**
 * The city layout, in 16-pixel tiles. All three cities share it. It comes in four sizes: a larger one
 * has the same middle, and more around it.
 * The city is a grid of blocks. Each has room for three buildings facing the street below them,
 * so a block can be drawn, and forgotten, without looking at any other. The middle of the city is
 * laid out by hand. Around it, each district follows its own mix of homes, shops and works.
 */
export const TILE = 16;
export const BLOCK_W = 24;
export const BLOCK_H = 11;
/** Blocks across and down, and where that begins, counted from the corner of the usual city. */
export const SIZES: Record<WorldSize, { cols: number; rows: number; col: number; row: number }> = {
  town: { cols: 22, rows: 24, col: 4, row: 8 },
  city: { cols: 32, rows: 40, col: 0, row: 0 },
  metro: { cols: 48, rows: 60, col: -8, row: -10 },
  giant: { cols: 64, rows: 80, col: -16, row: -20 },
};
/** The part laid out by hand, counted from the corner of the usual city. */
const MIDDLE = { col: 12, row: 15, cols: 8, rows: 10 } as const;
let size: WorldSize = 'city';
let { cols: COLS, rows: ROWS } = SIZES.city;
let MAP_W = COLS * BLOCK_W;
let MAP_H = ROWS * BLOCK_H;
/** Where the part laid out by hand begins, in blocks of this map. */
let CORE: { readonly col: number; readonly row: number } = { col: MIDDLE.col, row: MIDDLE.row };
// These change together, in `useMap`, and never while a city is on screen.
export { COLS, CORE, MAP_H, MAP_W, ROWS };

export interface Cell {
  x: number;
  y: number;
}
export type Shape = 'shop' | 'tall' | 'plain' | 'house' | 'factory' | 'open';
export interface Building {
  /** Null for the city's many buildings that are not a place in the game. */
  id: PlaceId | null;
  /** Set for homes that can be bought. */
  lot: HomeLot | null;
  name: string;
  /** Top-left tile and size. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The tile in front of the door, where the player stands to go in. */
  door: Cell;
  shape: Shape;
  /** Picks the wall colour and details. */
  variant: number;
  /** Picks the drawing, of many. */
  look: number;
}
export interface Place extends Building {
  id: PlaceId;
}
export interface Block {
  col: number;
  row: number;
  district: string;
  ground: 'built' | 'park' | 'water' | 'runway' | 'field';
  buildings: readonly Building[];
  trees: readonly Cell[];
  lamps: readonly Cell[];
}

const NAMES: Record<PlaceId, string> = {
  shelter: 'Shelter',
  county: 'County services',
  clinic: 'Clinic',
  library: 'Library',
  offices: 'Offices',
  bank: 'Bank',
  labor_office: 'Labor office',
  diner: 'Diner',
  loan_shop: 'Loans',
  market: 'Market',
  motel: 'Motel',
  apartments: 'Apartments',
  park: 'Park',
  bus_stop: 'Bus stop',
  realty: 'Homes for sale',
  airport: 'Airport',
  college: 'College',
  hospital: 'Hospital',
  cafe: 'Cafe',
  gym: 'Gym',
  mall: 'Mall',
  warehouse: 'Warehouse',
  hotel: 'Hotel',
  tower: 'Tower',
  theater: 'Theater',
  restaurant: 'Restaurant',
  gun_shop: 'Gun shop',
  police: 'Police station',
  car_lot: 'Car lot',
  school: 'School',
  courthouse: 'Courthouse',
  fire_station: 'Fire station',
  pharmacy: 'Pharmacy',
  laundromat: 'Laundromat',
  post_office: 'Post office',
  gas_station: 'Gas station',
  garage: 'Garage',
  barber: 'Barber',
  museum: 'Museum',
  stadium: 'Stadium',
  nightclub: 'Nightclub',
  factory: 'Factory',
  port: 'Port',
  radio: 'Radio station',
  farm: 'Farm',
  home: 'Your home',
};
const SHAPES: Partial<Record<PlaceId, Shape>> = {
  offices: 'tall',
  apartments: 'tall',
  county: 'tall',
  motel: 'tall',
  tower: 'tall',
  hotel: 'tall',
  hospital: 'tall',
  college: 'tall',
  diner: 'shop',
  market: 'shop',
  loan_shop: 'shop',
  library: 'shop',
  cafe: 'shop',
  mall: 'shop',
  realty: 'shop',
  restaurant: 'shop',
  gym: 'shop',
  gun_shop: 'shop',
  car_lot: 'shop',
  school: 'tall',
  courthouse: 'tall',
  fire_station: 'factory',
  pharmacy: 'shop',
  laundromat: 'shop',
  post_office: 'shop',
  gas_station: 'shop',
  garage: 'factory',
  barber: 'shop',
  museum: 'tall',
  stadium: 'factory',
  nightclub: 'shop',
  factory: 'factory',
  port: 'factory',
  radio: 'tall',
  farm: 'factory',
  police: 'tall',
  warehouse: 'factory',
  airport: 'factory',
};

type Slot = PlaceId | HomeLot | null;
/** The three buildings of the blocks that hold places or homes for sale, by "column,row". */
const NAMED: Record<string, readonly [Slot, Slot, Slot]> = {
  '3,3': ['shelter', 'county', 'clinic'],
  '4,3': ['library', 'offices', 'bank'],
  '3,4': ['labor_office', 'diner', 'loan_shop'],
  '4,4': ['market', 'motel', 'apartments'],
  '5,3': ['tower', 'police', 'restaurant'],
  '6,3': [null, 'hotel', 'theater'],
  '5,4': ['mall', null, 'cafe'],
  '5,2': ['car_lot', 'realty', null],
  '2,3': [null, 'college', null],
  '2,4': ['gun_shop', 'gym', null],
  '2,2': [null, 'hospital', null],
  '6,8': [null, 'warehouse', null],
  '1,9': [null, 'airport', null],
  '3,2': ['courthouse', null, 'post_office'],
  '4,2': ['museum', null, 'radio'],
  '6,2': ['fire_station', null, 'pharmacy'],
  '7,3': [null, 'nightclub', null],
  '6,4': ['laundromat', 'barber', 'gas_station'],
  '7,4': [null, 'garage', null],
  '2,6': [null, 'school', null],
  '4,6': [null, 'stadium', null],
  '0,8': [null, 'factory', null],
  '5,8': [null, 'port', null],
  '2,9': [null, 'farm', null],
  '0,0': ['lot_11', null, 'lot_12'],
  '1,0': [null, 'lot_10', null],
  '2,1': ['lot_7', null, 'lot_8'],
  '4,1': [null, 'lot_9', null],
  '6,1': ['lot_5', null, 'lot_6'],
  '1,4': [null, 'lot_3', null],
  '1,5': ['lot_1', null, 'lot_2'],
  '6,6': [null, 'lot_4', null],
  // Homes for sale further out. These count from the same corner, so they can be negative.
  '-3,2': ['lot_13', null, 'lot_14'],
  '-5,6': [null, 'lot_15', null],
  '10,1': ['lot_16', null, null],
  '12,5': [null, null, 'lot_17'],
  '2,-4': ['lot_18', null, 'lot_19'],
  '7,-6': [null, 'lot_20', null],
  '-7,-3': ['lot_21', null, null],
  '4,13': [null, 'lot_22', null],
  '11,12': ['lot_23', null, null],
  '-6,15': [null, 'lot_24', null],
};

/** What fills each block: homes, shops, towers, factories, park, river, landing strip. */
const PLAN = [
  'hhhphhhh',
  'hhhhhhhh',
  'hhsssttt',
  'hsssstst',
  'hhsssstt',
  'hhpsspts',
  'hhshsshh',
  'wwwwwwww',
  'iisihiii',
  'rrihhpii',
] as const;
const FILL: Record<string, readonly Shape[]> = {
  h: ['house'],
  s: ['shop', 'plain', 'shop', 'tall'],
  t: ['tall', 'tall', 'shop'],
  i: ['factory', 'factory', 'plain'],
};
const DISTRICTS: readonly [
  rows: number,
  names: readonly [west: string, middle: string, east: string],
][] = [
  [2, ['The Heights', 'Northgate', 'Hillcrest']],
  [5, ['Westside', 'Old Town', 'Downtown']],
  [7, ['Westside', 'Midtown', 'Eastgate']],
  [8, ['Riverside', 'Riverside', 'Riverside']],
  [MIDDLE.rows, ['Airfield', 'South Bank', 'Harbor']],
];
/** What a district is mostly made of. One letter per block, picked from at random. */
const MIX = {
  homes: 'hhhhhhhhsp',
  mixed: 'hhhhssstpp',
  shops: 'sssssstthp',
  towers: 'tttttsssp',
  works: 'iiiiiisshp',
  green: 'pphhhhhsgg',
  fields: 'ggggggghip',
} as const;
/** Everywhere outside the middle belongs to the closest of these, counted in blocks. */
const OUTER: readonly (readonly [name: string, col: number, row: number, mix: keyof typeof MIX])[] =
  [
    ['Pinewater', 3, 3, 'green'],
    ['Larkfield', 10, 3, 'homes'],
    ['Stony Ridge', 17, 3, 'green'],
    ['Copper Hill', 24, 3, 'homes'],
    ['Far Meadows', 30, 4, 'fields'],
    ['Millbrook', 4, 9, 'homes'],
    ['University Park', 11, 9, 'mixed'],
    ['Garden Row', 18, 9, 'homes'],
    ['Lantern District', 24, 10, 'shops'],
    ['Eastfield', 30, 11, 'homes'],
    ['Westgate', 3, 15, 'shops'],
    ['Sycamore', 8, 17, 'homes'],
    ['Financial District', 23, 16, 'towers'],
    ['Lakeview', 29, 17, 'mixed'],
    ['Orchard Flats', 4, 20, 'mixed'],
    ['Exchange', 24, 20, 'shops'],
    ['Riverbend', 9, 25, 'mixed'],
    ['Ironworks', 23, 26, 'works'],
    ['The Docks', 29, 25, 'works'],
    ['Southgate', 15, 28, 'shops'],
    ['Railyards', 4, 27, 'works'],
    ['Willow Creek', 9, 32, 'homes'],
    ['Market Square', 18, 32, 'shops'],
    ['Foundry Row', 26, 32, 'works'],
    ['Cottonwood', 3, 35, 'fields'],
    ['Sunnyside', 14, 37, 'homes'],
    ['Long Acre', 22, 37, 'green'],
    ['Saltmarsh', 29, 37, 'fields'],
  ];
/** Only in the larger worlds, around the usual city. */
const BEYOND: typeof OUTER = [
  ['Northwood', -4, -5, 'green'],
  ['Elm Grove', 6, -5, 'homes'],
  ['Summit Park', 16, -6, 'mixed'],
  ['Briar Hill', 26, -5, 'homes'],
  ['Quarry End', 36, -5, 'works'],
  ['Hollow Creek', -5, 5, 'homes'],
  ['Kingsbridge', 37, 6, 'shops'],
  ['Prairie View', -5, 14, 'fields'],
  ['Harborview', 37, 16, 'towers'],
  ['Mill Pond', -5, 25, 'green'],
  ['Steelyard', 37, 26, 'works'],
  ['Clover Field', -5, 36, 'fields'],
  ['Beacon Heights', 37, 37, 'homes'],
  ['Southfork', -4, 46, 'homes'],
  ['Maple Junction', 7, 45, 'mixed'],
  ['Canal Quarter', 17, 46, 'shops'],
  ['Freight End', 27, 45, 'works'],
  ['Marsh Lane', 37, 46, 'green'],
  ['High Pines', -12, -15, 'green'],
  ['Upper Falls', 3, -15, 'homes'],
  ['Observatory Hill', 16, -16, 'green'],
  ['New Haverley', 29, -15, 'shops'],
  ['Stone Harbor', 43, -14, 'mixed'],
  ['Windmill Flats', -13, 2, 'fields'],
  ['Eastmarch', 44, 2, 'homes'],
  ['Old Ferry', -13, 18, 'mixed'],
  ['Second City', 44, 19, 'towers'],
  ['Orchard End', -13, 34, 'homes'],
  ['Tanner Row', 44, 35, 'works'],
  ['Lower Falls', -12, 54, 'green'],
  ['Cedar Crossing', 3, 55, 'homes'],
  ['Southport', 16, 55, 'shops'],
  ['Salt Flats', 30, 55, 'fields'],
  ["World's Edge", 43, 54, 'fields'],
];
const inCore = (col: number, row: number): boolean =>
  col >= MIDDLE.col &&
  col < MIDDLE.col + MIDDLE.cols &&
  row >= MIDDLE.row &&
  row < MIDDLE.row + MIDDLE.rows;
const RIVER = MIDDLE.row + PLAN.findIndex((line) => line.startsWith('w'));
function outerOf(col: number, row: number): (typeof OUTER)[number] {
  let best = OUTER[0]!;
  let least = Infinity;
  for (const one of SIZES[size].col < 0 ? [...OUTER, ...BEYOND] : OUTER) {
    const away = (one[1] - col) ** 2 + (one[2] - row) ** 2;
    if (away < least) {
      least = away;
      best = one;
    }
  }
  return best;
}
const districtOf = (col: number, row: number): string =>
  inCore(col, row)
    ? DISTRICTS.find(([below]) => row - MIDDLE.row < below)![1][
        col - MIDDLE.col < 2 ? 0 : col - MIDDLE.col < 5 ? 1 : 2
      ]
    : row === RIVER
      ? 'Riverside'
      : outerOf(col, row)[0];

/** What is behind the doors that are not places of their own, by the look of the building. */
const BRANCHES: Record<Exclude<Shape, 'house' | 'open'>, readonly PlaceId[]> = {
  shop: [
    ...(['market', 'diner', 'cafe', 'restaurant', 'pharmacy', 'laundromat', 'barber'] as const),
    ...(['gas_station', 'gym', 'mall', 'market', 'diner', 'cafe', 'loan_shop'] as const),
    ...(['post_office', 'library', 'nightclub', 'gun_shop', 'car_lot', 'realty'] as const),
  ],
  plain: ['clinic', 'bank', 'theater', 'labor_office', 'garage', 'restaurant', 'gym', 'market'],
  tall: [
    ...(['offices', 'apartments', 'hotel', 'motel', 'offices', 'tower', 'apartments'] as const),
    ...(['hospital', 'police', 'school', 'college', 'museum', 'radio', 'offices'] as const),
  ],
  factory: ['warehouse', 'factory', 'garage', 'warehouse', 'factory', 'fire_station'],
};

const SLOTS = [
  { x: 1, w: 6 },
  { x: 8, w: 6 },
  { x: 15, w: 5 },
] as const;
/** Repeatable scatter, so the city is always the same city. */
const pick = (a: number, b: number, c: number, size: number): number => {
  const n = Math.imul(a * 374761393 + b * 668265263 + c * 144665, 1274126177);
  return ((n ^ (n >>> 13)) >>> 0) % size;
};

function kindOf(col: number, row: number): string {
  if (inCore(col, row)) return PLAN[row - MIDDLE.row]![col - MIDDLE.col]!;
  if (row === RIVER) return 'w';
  const mix = MIX[outerOf(col, row)[3]];
  return mix[pick(col, row, 40, mix.length)]!;
}

/** Counted from the corner of the usual city, so that the same block is the same in every size. */
function makeBlock(col: number, row: number): Block {
  const from = SIZES[size];
  const left = (col - from.col) * BLOCK_W;
  const top = (row - from.row) * BLOCK_H;
  const own = `${col - MIDDLE.col},${row - MIDDLE.row}`;
  const named = NAMED[own];
  // Somewhere with a home for sale is built on, whatever the district is like.
  const kind = named && !inCore(col, row) ? 'h' : kindOf(col, row);
  const district = districtOf(col, row);
  const buildings: Building[] = [];
  const trees: Cell[] = [];
  const at = (x: number, y: number): Cell => ({ x: left + x, y: top + y });
  const start = own === '3,5';
  if (start) {
    // The park where every run begins.
    buildings.push({
      ...{
        id: 'park',
        lot: null,
        name: NAMES.park,
        w: 18,
        h: 5,
        shape: 'open',
        variant: 0,
        look: 0,
      },
      ...at(1, 2),
      door: at(9, 3),
    });
    for (const [x, y] of [
      [2, 3],
      [5, 5],
      [7, 2],
      [11, 6],
      [17, 2],
      [18, 6],
    ] as const)
      trees.push(at(x, y));
  } else if (own === '4,5') {
    buildings.push({
      ...{
        id: 'bus_stop',
        lot: null,
        name: NAMES.bus_stop,
        w: 5,
        h: 2,
        shape: 'open',
        variant: 0,
        look: 0,
      },
      ...at(5, 2),
      door: at(7, 1),
    });
    for (const [x, y] of [
      [1, 4],
      [12, 3],
      [15, 5],
      [18, 3],
    ] as const)
      trees.push(at(x, y));
  } else if (kind === 'p') {
    buildings.push({
      ...{
        id: 'park',
        lot: null,
        name: NAMES.park,
        w: 18,
        h: 6,
        shape: 'open',
        variant: 0,
        look: 0,
      },
      ...at(1, 2),
      door: at(9, 3),
    });
    for (let i = 0; i < 9; i++) {
      const tree = at(1 + i * 2, 2 + pick(col, row, i, 5));
      if (tree.x !== left + 9) trees.push(tree);
    }
  } else if (kind === 'g') {
    trees.push(at(0, 3), at(19, 6));
  } else if (kind !== 'w' && !(kind === 'r' && col === MIDDLE.col)) {
    const fill = FILL[kind] ?? FILL['i']!;
    SLOTS.forEach((slot, i) => {
      const what = named?.[i] ?? null;
      const lot = what?.startsWith('lot_') ? (what as HomeLot) : null;
      let id = what !== null && lot === null ? (what as PlaceId) : null;
      const shape = lot
        ? 'house'
        : id
          ? (SHAPES[id] ?? 'plain')
          : fill[pick(col, row, i, fill.length)]!;
      if (id === null && shape !== 'house' && shape !== 'open') {
        const choices = BRANCHES[shape];
        // Each building along a street takes the next kind on the list, so twins are rare.
        const first =
          (((col * 3 + i) % choices.length) + choices.length + pick(row, 5, 20, choices.length)) %
          choices.length;
        for (let next = 0; next < choices.length; next++) {
          id = choices[(first + next) % choices.length]!;
          if (!buildings.some((b) => b.id === id)) break;
        }
      }
      const h = 6;
      buildings.push({
        ...{ id, lot, w: slot.w, h, shape },
        name: id === null ? '' : NAMES[id],
        variant: pick(col, row, i + 7, 5),
        look: pick(col, row, i + 60, 1 << 20),
        ...at(slot.x, 2),
        door: at(slot.x + Math.floor(slot.w / 2), 2 + h),
      });
    });
    if (kind === 'h') trees.push(at(7, 3), at(14, 5));
  }
  return {
    ...{ col: col - from.col, row: row - from.row, district, buildings, trees },
    ground:
      start || kind === 'p' || own === '4,5'
        ? 'park'
        : kind === 'w'
          ? 'water'
          : kind === 'r'
            ? 'runway'
            : kind === 'g'
              ? 'field'
              : 'built',
    lamps: kind === 'g' ? [] : [at(7, 8), at(14, 8)],
  };
}
export let BLOCKS: readonly Block[] = [];
/** Every part of town. The people who live there are numbered in this order. */
export let DISTRICT_NAMES: readonly string[] = [];
/** How many people of each part of town can be met in its streets. */
export const NEIGHBORS = 50;
export const homeOfResident = (who: number): string =>
  DISTRICT_NAMES[Math.floor(who / NEIGHBORS)] ?? DISTRICT_NAMES[0]!;

export const blockAt = (x: number, y: number): Block | undefined =>
  x < 0 || y < 0 || x >= MAP_W || y >= MAP_H
    ? undefined
    : BLOCKS[Math.floor(y / BLOCK_H) * COLS + Math.floor(x / BLOCK_W)];

const main = new Map<PlaceId, Place>();
const branches = new Map<PlaceId, Place[]>();
const isPlace = (b: Building): b is Place => b.id !== null;
function findPlaces(): void {
  const lots: Building[] = [];
  main.clear();
  branches.clear();
  for (const block of BLOCKS) {
    const own = `${block.col - CORE.col},${block.row - CORE.row}`;
    const known: readonly Slot[] | null =
      own === '3,5' || own === '4,5' ? null : (NAMED[own] ?? []);
    for (const b of block.buildings) {
      if (b.lot !== null) lots.push(b);
      if (!isPlace(b)) continue;
      if (known === null || known.includes(b.id)) main.set(b.id, b);
      const same = branches.get(b.id);
      if (same) same.push(b);
      else branches.set(b.id, [b]);
    }
  }
  LOTS = lots;
  PLACES = [...main.values()];
}
export let LOTS: readonly Building[] = [];
/**
 * The best known one of every kind of place, all in the middle of the city. The player's own home
 * is not among them, since that depends on what they bought.
 */
export let PLACES: readonly Place[] = [];
/** Every building of one kind. */
export const branchesOf = (id: PlaceId): readonly Place[] => branches.get(id) ?? [];

export const placeName = (id: PlaceId): string => NAMES[id];
/** Where a place is. `home` is wherever the player's own lot is. */
export function placeInfo(id: PlaceId, home: HomeLot | null = null): Place {
  if (id !== 'home') return main.get(id)!;
  const lot = LOTS.find((b) => b.lot === home) ?? LOTS[0]!;
  return { ...lot, id: 'home', name: NAMES.home };
}
/** The building of that kind closest to a tile. */
export function nearest(id: PlaceId, from: Cell, home: HomeLot | null = null): Place {
  let best = placeInfo(id, home);
  if (id === 'home') return best;
  let least = Infinity;
  for (const b of branchesOf(id)) {
    const away = Math.abs(b.door.x - from.x) + Math.abs(b.door.y - from.y);
    if (away < least) {
      least = away;
      best = b;
    }
  }
  return best;
}
export const districtAt = (cell: Cell): string => blockAt(cell.x, cell.y)?.district ?? '';

export let PARK_POND = { x: 0, y: 0, w: 4, h: 2 };

const inside = (x: number, y: number, r: { x: number; y: number; w: number; h: number }): boolean =>
  x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

let SOLID = new Uint8Array(0);
const fill = (r: { x: number; y: number; w: number; h: number }): void => {
  for (let y = r.y; y < r.y + r.h; y++) SOLID.fill(1, y * MAP_W + r.x, y * MAP_W + r.x + r.w);
};
function findWalls(): void {
  SOLID = new Uint8Array(MAP_W * MAP_H);
  fill({ x: 0, y: 0, w: MAP_W, h: 2 });
  fill(PARK_POND);
  for (const block of BLOCKS) {
    if (block.ground === 'water') {
      // The river runs under the bridges.
      fill({ x: block.col * BLOCK_W, y: block.row * BLOCK_H + 2, w: 20, h: 6 });
    }
    for (const b of block.buildings) if (b.id !== 'park') fill(b);
    for (const tree of block.trees) fill({ ...tree, w: 1, h: 1 });
  }
  previous = new Int32Array(SOLID.length);
  seen = new Uint32Array(SOLID.length);
  queue = new Int32Array(SOLID.length);
  search = 0;
}
export const isWalkable = (x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && SOLID[y * MAP_W + x] === 0;

/** Further than this, in tiles, nobody works out a way on foot or by car. */
export const FAR = 200;
/** How far around the two ends a way is looked for. */
const DETOUR = 26;
let previous = new Int32Array(0);
/** Which search last looked at a tile. Saves clearing the whole city before every search. */
let seen = new Uint32Array(0);
let search = 0;
let queue = new Int32Array(0);
/** Shortest walk between two tiles, start excluded. Empty if already there, too far or no way. */
export function findPath(from: Cell, to: Cell): Cell[] {
  if (!isWalkable(to.x, to.y) || (from.x === to.x && from.y === to.y)) return [];
  if (from.x < 0 || from.y < 0 || from.x >= MAP_W || from.y >= MAP_H) return [];
  if (Math.abs(from.x - to.x) + Math.abs(from.y - to.y) > FAR) return [];
  const left = Math.min(from.x, to.x) - DETOUR;
  const right = Math.max(from.x, to.x) + DETOUR;
  const top = (Math.min(from.y, to.y) - DETOUR) * MAP_W;
  const bottom = (Math.max(from.y, to.y) + DETOUR) * MAP_W;
  search++;
  const start = from.y * MAP_W + from.x;
  const goal = to.y * MAP_W + to.x;
  seen[start] = search;
  queue[0] = start;
  let last = 1;
  for (let i = 0; i < last && seen[goal] !== search; i++) {
    const at = queue[i]!;
    const x = at % MAP_W;
    for (const step of [1, -1, MAP_W, -MAP_W]) {
      if (step === 1 ? x + 1 >= MAP_W || x >= right : step === -1 && (x === 0 || x <= left))
        continue;
      const next = at + step;
      if (next < 0 || next >= SOLID.length || next < top || next > bottom) continue;
      if (SOLID[next] === 1 || seen[next] === search) continue;
      seen[next] = search;
      previous[next] = at;
      queue[last++] = next;
    }
  }
  if (seen[goal] !== search) return [];
  const path: Cell[] = [];
  for (let at = goal; at !== start; at = previous[at]!) {
    path.push({ x: at % MAP_W, y: Math.floor(at / MAP_W) });
  }
  return path.reverse();
}

/** The building someone at this tile could go into, if any. */
export function buildingAt(x: number, y: number, home: HomeLot | null = null): Place | null {
  for (const b of blockAt(x, y)?.buildings ?? []) {
    if (b.id === 'park' && inside(x, y, b)) return b as Place;
    if (Math.abs(b.door.x - x) > 1 || b.door.y !== y) continue;
    if (isPlace(b)) return b;
    if (b.lot !== null && b.lot === home) return placeInfo('home', home);
  }
  return null;
}
/** The house whose door this is, when it belongs to somebody else. */
export const houseAt = (x: number, y: number): Building | null =>
  blockAt(x, y)?.buildings.find(
    (b) => b.shape === 'house' && b.lot === null && b.door.y === y && Math.abs(b.door.x - x) < 1,
  ) ?? null;
export const placeAt = (x: number, y: number, home: HomeLot | null = null): PlaceId | null =>
  buildingAt(x, y, home)?.id ?? null;

/** Lays the city out in another size. Only between games: whoever draws it reads it afresh. */
export function useMap(next: WorldSize): void {
  if (next === size && BLOCKS.length > 0) return;
  size = next;
  const { cols, rows, col, row } = SIZES[next];
  COLS = cols;
  ROWS = rows;
  MAP_W = cols * BLOCK_W;
  MAP_H = rows * BLOCK_H;
  CORE = { col: MIDDLE.col - col, row: MIDDLE.row - row };
  BLOCKS = Array.from({ length: cols * rows }, (_, i) =>
    makeBlock(col + (i % cols), row + Math.floor(i / cols)),
  );
  DISTRICT_NAMES = [...new Set(BLOCKS.map((b) => b.district))];
  PARK_POND = {
    ...PARK_POND,
    ...{ x: (CORE.col + 3) * BLOCK_W + 13, y: (CORE.row + 5) * BLOCK_H + 4 },
  };
  findPlaces();
  findWalls();
}
useMap('city');
