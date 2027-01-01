/** The inside of every place, laid out as text: one letter per 16-pixel tile. */
import type { Home } from '../data/schemas/index.ts';
import type { HousingId, PlaceId } from '../sim/core/types.ts';
import { FURNITURE_GOODS, HOME_PLANS, RENTALS } from './homes.ts';
import { box, drawCar, shade, type Ctx2D } from './art.ts';
import { paintOf, type PackRoom } from './fronts.ts';
import { TILE, type Cell } from './map.ts';
import { PALETTE } from './palette.ts';

const P = PALETTE;

/**
 * . floor   = rug   X staff stand here   N visitors stand here
 * C counter D desk with screen  T table  h chair  B bed  M clinic bed  O sofa
 * S goods on shelves  K books  F kitchen  V machine  E crates  G exercise machine
 * u v front and back of a car  # bars  Y sink
 * % inside wall  H shower  t toilet  I piano  U aquarium  , terrace  ~ water
 * P plant  L lamp  Q big screen  A art on an easel  W water cooler
 */
interface Room {
  floor: string;
  wall: string;
  accent: string;
  tiled?: boolean;
  plan: readonly string[];
}
const room = (
  floor: string,
  wall: string,
  accent: string,
  plan: readonly string[],
  tiled = false,
): Room => ({ floor, wall, accent, plan, tiled });
const WOOD = '#8a6a4c';
const LINO = '#b9bcc4';
const CARPET = '#4d4f6d';

/** Eight rows of sixteen. Walls go round the outside. */
const ROOMS: Record<Exclude<PlaceId, 'park' | 'bus_stop' | 'home'>, Room> = {
  shelter: room(
    LINO,
    P.teal,
    P.teal,
    [
      'B.B.B.B..B.B.B.B',
      '................',
      'B.B.B.B..B.B.B.B',
      '..N..........N..',
      'CCXC.....TT..TT.',
      '...N....hTT..TTh',
      'P.............HH',
      '....N......N...P',
    ],
    true,
  ),
  county: room(
    LINO,
    P.steel,
    P.steel,
    [
      'KK..KK....KK..KK',
      '..X....X....X...',
      'CCCCCCCCCCCCCCC.',
      '..N....N....N...',
      '................',
      '.hhhh..hhhh..P..',
      '......N.........',
      'W.hhhh..hhhh...P',
    ],
    true,
  ),
  clinic: room(
    '#c9d6d6',
    P.sky,
    P.red,
    [
      'M..M..M...KK..W.',
      '..X.............',
      '.........CCXC...',
      'M..M.....N...N..',
      '.....X..........',
      '..........hhhh..',
      'P....N..........',
      '..........hhhh.P',
    ],
    true,
  ),
  library: room(WOOD, P.plum, P.violet, [
    'KKKKKK....KKKKKK',
    '................',
    'KKKKK..CXC.KKKKK',
    '........N.......',
    'hTTh..........hT',
    '.TT..N....N....T',
    '.....hTTh.......',
    'P.....TT.......P',
  ]),
  offices: room(CARPET, P.steel, P.blue, [
    'KK.D..D..D..D.KK',
    '...h..h..h..h...',
    '................',
    '...D..D..D..D..W',
    '.N.h..h..h..h...',
    '................',
    '..CCXC....OOO..P',
    'P..N.........N..',
  ]),
  bank: room(
    '#a7a08c',
    P.moss,
    P.moss,
    [
      'V..........K..K.',
      '..X...X...X.....',
      'CCCCCCCCCCCC..D.',
      '..N...N...N...h.',
      '................',
      '....======......',
      'P...======..OO.P',
      'V.........N.....',
    ],
    true,
  ),
  labor_office: room(
    '#8f8a80',
    P.orange,
    P.orange,
    [
      'EE..K......K..EE',
      '....X...........',
      'CCCCCC......D...',
      '...N........h...',
      '......N.........',
      '.hhhhhh..hhhhh..',
      'V......N........',
      '.hhhhhh..hhhhh.W',
    ],
    true,
  ),
  diner: room(
    '#d6cfc0',
    P.red,
    P.red,
    [
      'FFFF.X...FFFFFFF',
      'CCCCCCCCCCCCC...',
      'h.h.h.h.h.h.h...',
      '..N....N........',
      'hTTh.hTTh..hTTh.',
      '.TT...TT....TT..',
      '.........N......',
      'P.hTTh.....hTTh.',
    ],
    true,
  ),
  loan_shop: room(
    '#a89a72',
    P.gold,
    P.gold,
    [
      'V..............V',
      '...X....X.......',
      'CCCCCCCCCCCCCC..',
      '...N....N.......',
      '................',
      '.......N........',
      '..hhh......hhh..',
      'P..............P',
    ],
    true,
  ),
  market: room(
    LINO,
    P.green,
    P.green,
    [
      'SSSSSSSSSSSSSSSS',
      '................',
      'SSSSS..SSSSS..SS',
      '..N...........SS',
      'SSSSS..SSSSS....',
      '.......N........',
      '..CXC..CXC...EEE',
      '...N....N.......',
    ],
    true,
  ),
  motel: room('#75546a', P.plum, P.plum, [
    'V..K........B..L',
    '..X.........B...',
    'CCCCC...........',
    '..N.........B..L',
    '............B...',
    '..OOO..N........',
    '......====.....P',
    'P.....====..OO..',
  ]),
  apartments: room(WOOD, P.brick, P.brick, [
    'KKK..........FFF',
    '...X............',
    'CCCC..N......TT.',
    '..N.........hTTh',
    '................',
    '.OOO..=====..N..',
    'L.....=====.....',
    'P.OOO.=====..A.P',
  ]),
  realty: room('#9aa39a', P.teal, P.teal, [
    'A..A..A..A..A..A',
    '................',
    '..D......D......',
    '..X......X...OO.',
    '..N......N......',
    '......====......',
    'W.....====...N.P',
    'P...............',
  ]),
  airport: room(
    '#aab0bb',
    P.blue,
    P.blue,
    [
      'QQQQ........QQQQ',
      '..X...X...X.....',
      'CCCCCCCCCCCC..V.',
      '..N...N...N.....',
      '................',
      '.hhhhhh.hhhhhh..',
      'E......N.......E',
      '.hhhhhh.hhhhhh.P',
    ],
    true,
  ),
  college: room('#8d7a5e', P.violet, P.violet, [
    '....QQQQQQQQ....',
    '........X.......',
    '..T..T..T..T..T.',
    '..h..h..h..h..h.',
    '..T..T..T..T..T.',
    '..h..h..h..h..h.',
    'KK......N.....KK',
    'P..N............',
  ]),
  hospital: room(
    '#d3dcdf',
    P.sky,
    P.red,
    [
      'M..M..M..M..M..M',
      '................',
      '..X.......X.....',
      'M..M..M..M..M..M',
      '................',
      'CCXCC......hhhh.',
      '..N....N........',
      'W..........hhhhP',
    ],
    true,
  ),
  cafe: room(WOOD, P.clay, P.clay, [
    'FFFF.......A...A',
    '..X.............',
    'CCCCCC...hTh.hTh',
    '..N.............',
    '........N.......',
    '.hTh..hTh...OOO.',
    'P...........TT..',
    '.hTh..hTh....N.P',
  ]),
  gun_shop: room(WOOD, P.soil, P.soil, [
    'KKKKEEKKKKEEKKKK',
    '....X......X....',
    'CCCCCCCCCCCCCCC.',
    '..N....N.....N..',
    '................',
    'EE...CCCC....EE.',
    '......N.........',
    'P..............P',
  ]),
  police: room(
    LINO,
    P.blue,
    P.blue,
    [
      'DD..DD..KK.KK.KK',
      '.X...X..........',
      'CCCCCCCCCC......',
      '..N...N......N..',
      '................',
      'hhhh..hhhh...hhh',
      '....N...........',
      'W..............P',
    ],
    true,
  ),
  car_lot: room(LINO, P.orange, P.orange, [
    'P...D...D......P',
    '....X...X.......',
    '..N......N......',
    '................',
    '.uv...uv...uv...',
    '................',
    '....N......N....',
    'W..............P',
  ]),
  gym: room('#6b6f7e', P.orange, P.orange, [
    'G.G.G.G.G.G.G.G.',
    '................',
    '....N......N....',
    'G..G..=====..G.G',
    '......=====.....',
    'CXC...=====..N..',
    '.N...........G.G',
    'W..............P',
  ]),
  mall: room(
    '#cfc8bd',
    P.plum,
    P.plum,
    [
      'SSSS..SSSS..SSSS',
      '................',
      'SSCXC.SSSS.CXCSS',
      '...N........N...',
      '................',
      '..P.OO.P..P.OO.P',
      '.......N........',
      'V..............V',
    ],
    true,
  ),
  warehouse: room('#8b8d93', P.steel, P.steel, [
    'EEEE..EEEE..EEEE',
    'EEEE..EEEE..EEEE',
    '................',
    'EEEE..EEEE..EEEE',
    '....N......N....',
    'EEEE..EEEE......',
    '...........CXC..',
    'V.....N.....N...',
  ]),
  hotel: room('#7c4a4a', P.gold, P.gold, [
    'L..KKKKKK.....VL',
    '.....X..........',
    '..CCCCCCC...TT..',
    '.....N......TT..',
    '....======......',
    '.OO.======.OO.N.',
    '....======......',
    'P..............P',
  ]),
  tower: room(CARPET, P.blue, P.blue, [
    'D..D..D..QQQQQQ.',
    'h..h..h.........',
    '........hTTTTTTh',
    'D..D..D.hTTTTTTh',
    'h..h..h....X....',
    '................',
    '.N..CCXCC....N..',
    'P.....N........P',
  ]),
  theater: room('#3d2f45', P.red, P.red, [
    '..QQQQQQQQQQQQ..',
    '................',
    '.hhhhhh..hhhhhh.',
    '................',
    '.hhhhhh..hhhhhh.',
    '.......N........',
    'CCXCC......V....',
    '..N..........N.P',
  ]),
  restaurant: room('#5b4236', P.moss, P.moss, [
    'FFFFFF..A....A..',
    '...X............',
    'CCCCCC..hTTh.hTh',
    '...N.....TT.....',
    'P...........N...',
    '.hTTh.hTTh.hTTh.',
    '..TT...TT...TT..',
    'P......N.......P',
  ]),
  school: room(WOOD, P.gold, P.gold, [
    'QQQQ.KK..KK.QQQQ',
    '..X..........X..',
    '.T..T..T..T..T..',
    '.h..h..h..h..h..',
    '................',
    '.T..T..T..T..T..',
    '.h..h..h..h..h..',
    'P..N....N....N.P',
  ]),
  courthouse: room(WOOD, P.steel, P.soil, [
    'KK...CCCCCC...KK',
    '.......X........',
    '..CC........CC..',
    '..h....N.....h..',
    '................',
    'hhhhhh..hhhhhh..',
    'hhhhhh..hhhhhh..',
    'P......N.......P',
  ]),
  fire_station: room(
    LINO,
    P.red,
    P.red,
    [
      'EE..KK...B.B.B.B',
      '.........B.B.B.B',
      '..uv...uv.......',
      '................',
      '..X......X......',
      'TTT.........OOO.',
      'hhh...N......N..',
      'W..............P',
    ],
    true,
  ),
  pharmacy: room(
    LINO,
    P.green,
    P.green,
    [
      'SSSSSS..SSSSSS.W',
      '................',
      'CCXCC....CCXCC..',
      '..N........N....',
      '................',
      'SSSS.SSSS..SSSS.',
      '.......N........',
      'P..........hhh.P',
    ],
    true,
  ),
  laundromat: room(
    LINO,
    P.sky,
    P.blue,
    [
      'V.V.V.V..V.V.V.V',
      '................',
      '..N........N....',
      'V.V.V....V.V.V..',
      '................',
      '.hhhh.TT.hhhh...',
      '...X....N.......',
      'V..............P',
    ],
    true,
  ),
  post_office: room(
    LINO,
    P.blue,
    P.blue,
    [
      'EE.KK.KK.KK.EEEE',
      '..X...X...X.....',
      'CCCCCCCCCCCCC...',
      '..N...N...N.....',
      '................',
      '....TTTT....EE..',
      '.......N........',
      'V..............P',
    ],
    true,
  ),
  gas_station: room(
    LINO,
    P.orange,
    P.orange,
    [
      'SSSS.SSSS.SSSS.V',
      '................',
      'SSSS.SSSS...CXC.',
      '.............N..',
      '..N.............',
      'VV...FFF....EE..',
      '.......N........',
      'P..............W',
    ],
    true,
  ),
  garage: room('#8b8d93', P.steel, P.orange, [
    'EE.KK.EE.KK.EE.V',
    '................',
    '..uv....uv......',
    '..X......X......',
    '................',
    '..uv....uv..CC..',
    '.....N.......N..',
    'EE............OO',
  ]),
  barber: room(
    LINO,
    P.red,
    P.red,
    [
      'Q..Q..Q..Q..Q..P',
      '................',
      '.h..h..h..h..h..',
      '.X.....X.....X..',
      '................',
      '..OOO......OOO..',
      '....N..N....N...',
      'V..............P',
    ],
    true,
  ),
  museum: room(WOOD, P.violet, P.violet, [
    'A.A.A.A..A.A.A.A',
    '................',
    '...N.......N....',
    '..CC..====..CC..',
    '......====......',
    'A............A..',
    '..CXC..N........',
    'P..............P',
  ]),
  stadium: room('#4d7a4b', P.green, P.gold, [
    'hhhhhhhhhhhhhhhh',
    'hhhhhhhhhhhhhhhh',
    '................',
    '..====....====..',
    '..====.X..====..',
    '..====....====..',
    '....N....N......',
    'CXC............V',
  ]),
  nightclub: room(
    '#2c2440',
    P.plum,
    P.rose,
    [
      'QQ.V..QQQQ..V.QQ',
      '.......X........',
      '...==========...',
      '...==========...',
      '...==========.N.',
      'CCXCC.....OO.OO.',
      '..N.....N.......',
      'P..............P',
    ],
    true,
  ),
  factory: room('#8b8d93', P.slate, P.orange, [
    'VV.VV.VV.VV.VV.V',
    '................',
    'CCCCCCCCCCCCCC..',
    '..X....X....X...',
    'CCCCCCCCCCCCCC..',
    '................',
    'EE..N.....N..EEE',
    'EE............EE',
  ]),
  port: room('#8b8d93', P.teal, P.teal, [
    'EEEE.EEEE.EEEE..',
    'EEEE.EEEE.EEEE..',
    '................',
    '..X.......X.....',
    'EEE..EEE..EEE...',
    'EEE..EEE..EEE...',
    '.....N.......N..',
    'D.............PP',
  ]),
  radio: room(CARPET, P.rose, P.rose, [
    'KKK.QQQQQQQ..KKK',
    '................',
    '..D..D....D..D..',
    '..X..h....h..X..',
    '................',
    '..OOO.====.OOO..',
    '......====......',
    'P..N........N..P',
  ]),
  farm: room('#7d6a45', P.moss, P.green, [
    'EE.PPPPPPPPPP.EE',
    '................',
    'PPPPPP..PPPPPP..',
    '..X.............',
    'PPPPPP..PPPPPP..',
    '...........N....',
    'EE...CXC.....EE.',
    '...N.........EEE',
  ]),
};
/** Floor, wall and accent of each kind of home. The plan is its own. */
const HOME_STYLE: Record<Home['kind'], readonly [string, string, string]> = {
  condo: [WOOD, P.steel, P.teal],
  cottage: [WOOD, P.moss, P.moss],
  bungalow: [WOOD, P.clay, P.clay],
  townhouse: ['#7a5b46', P.brick, P.gold],
  family: ['#93714f', P.sky, P.green],
  loft: ['#6d6f7a', P.slate, P.orange],
  villa: ['#a3825a', P.paper, P.violet],
};
const RENTED: readonly [string, string, string] = [WOOD, P.brick, P.brick];

/** Where people are held at the police station. */
const CELL = room('#6f7480', P.steel, P.steel, [
  'B...B..Y...B...B',
  'B...B......B...B',
  '................',
  '...N........N...',
  '................',
  '................',
  '####.######.####',
  '.......N........',
]);

const OPEN = new Set(['.', '=', 'X', 'N', 'h', ',']);
export interface Interior {
  room: Room;
  /** In tiles, walls included. */
  w: number;
  h: number;
  /** Where people come in. Walking down from here leads back out. */
  door: Cell;
  staff: readonly Cell[];
  visitors: readonly Cell[];
  fixtures: readonly Fixture[];
  /** Places for furniture that has not been bought yet. */
  empty: readonly { x: number; y: number; letter: string }[];
}
/** One bed, one shelf, one counter: something to walk up to and use. */
export interface Fixture {
  /** Its place in the list, the same every time for the same plan. */
  id: number;
  letter: string;
  cells: readonly Cell[];
}
const cells = (plan: readonly string[], letter: string): Cell[] =>
  plan.flatMap((row, y) =>
    [...row].flatMap((ch, x) => (ch === letter ? [{ x: x + 1, y: y + 2 }] : [])),
  );

const USABLE = 'CDTBMOSKFVEGYHtQAIULWu';
/** Long rows of shelves are several shelves, so that each can hold something else. */
const SPLIT = new Set(['S', 'K', 'E', 'V']);
const SHELF = 4;
function fixturesOf(plan: readonly string[]): Fixture[] {
  const found: Fixture[] = [];
  const seen = new Set<string>();
  plan.forEach((row, y0) =>
    [...row].forEach((letter, x0) => {
      if (!USABLE.includes(letter) || seen.has(`${x0},${y0}`)) return;
      const group: Cell[] = [];
      const queue = [[x0, y0]];
      seen.add(`${x0},${y0}`);
      for (const [x, y] of queue as [number, number][]) {
        group.push({ x: x + 1, y: y + 2 });
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const [nx, ny] = [x + dx, y + dy];
          if (plan[ny]?.[nx] !== letter || seen.has(`${nx},${ny}`)) continue;
          if (SPLIT.has(letter) && (nx - x0 >= SHELF || nx < x0)) continue;
          seen.add(`${nx},${ny}`);
          queue.push([nx, ny]);
        }
      }
      found.push({ id: found.length, letter, cells: group });
    }),
  );
  return found;
}

export interface Dwelling {
  /** The home that was bought, or how the player rents. */
  homeId: string | null;
  kind: Home['kind'] | null;
  housing: HousingId;
  /** Ids of what the player has bought. */
  goods: readonly string[];
}
export const NO_DWELLING: Dwelling = { homeId: null, kind: null, housing: 'street', goods: [] };

/** Null for places in the open air. */
export function interiorOf(place: PlaceId, who = NO_DWELLING, jailed = false): Interior | null {
  if (place === 'park' || place === 'bus_stop') return null;
  let found: Room;
  let own = 0;
  if (place === 'home') {
    const [floor, wall, accent] = HOME_STYLE[who.kind ?? 'condo'];
    const plan = HOME_PLANS[who.homeId ?? ''] ?? HOME_PLANS['canal_condo']!;
    found = room(floor, wall, accent, plan);
    own = plan.length;
  } else {
    const wanted = who.housing === 'motel' ? 'motel' : 'apartments';
    const rental = place === wanted ? RENTALS[who.housing] : undefined;
    found = rental ? room(...RENTED, rental.plan) : jailed ? CELL : ROOMS[place];
    if (rental && !rental.furnished) own = rental.own;
  }
  const empty: { x: number; y: number; letter: string }[] = [];
  const plan = found.plan.map((row, y) =>
    y >= own
      ? row
      : [...row]
          .map((letter, x) => {
            // A chair comes with the table or the desk it stands at.
            const by = [found.plan[y]![x - 1], found.plan[y]![x + 1], found.plan[y - 1]?.[x]];
            const goods =
              FURNITURE_GOODS[
                letter === 'h' ? (by.find((l) => l === 'T' || l === 'D') ?? '') : letter
              ];
            if (!goods || goods.some((good) => who.goods.includes(good))) return letter;
            empty.push({ x: x + 1, y: y + 2, letter });
            return '.';
          })
          .join(''),
  );
  return built({ ...found, plan }, empty);
}
function built(look: Room, empty: Interior['empty']): Interior {
  const { plan } = look;
  const w = plan[0]!.length + 2;
  const h = plan.length + 3;
  return {
    room: look,
    ...{ w, h, empty },
    door: { x: Math.floor(w / 2), y: h - 2 },
    staff: cells(plan, 'X'),
    visitors: cells(plan, 'N'),
    fixtures: fixturesOf(plan),
  };
}

/** One of the drawings in packs/. */
export const insideOf = (one: PackRoom): Interior =>
  built(room(paintOf(one.floor), paintOf(one.wall), paintOf(one.accent), one.plan, one.tiled), []);

export const roomWalkable = (
  { door, h, room: { plan } }: Interior,
  x: number,
  y: number,
): boolean => (x === door.x && y === h - 1) || OPEN.has(plan[y - 2]?.[x - 1] ?? '#');

/** Where to stand to use something: the reachable tile next to it that is the shortest walk. */
export function standFor(inside: Interior, fixture: Fixture, from: Cell): Cell | null {
  let best: Cell | null = null;
  let least = Infinity;
  for (const { x, y } of fixture.cells) {
    for (const [dx, dy] of [
      [0, 1],
      [1, 0],
      [-1, 0],
      [0, -1],
    ] as const) {
      const cell = { x: x + dx, y: y + dy };
      if (cell.y >= inside.h - 1 || !roomWalkable(inside, cell.x, cell.y)) continue;
      const here = cell.x === from.x && cell.y === from.y;
      const steps = here ? 0 : roomPath(inside, from, cell).length || Infinity;
      if (steps < least) {
        least = steps;
        best = cell;
      }
    }
  }
  return best;
}

/** Shortest way across a room, start excluded. */
export function roomPath(inside: Interior, from: Cell, to: Cell): Cell[] {
  const key = (c: Cell): number => c.y * inside.w + c.x;
  if (!roomWalkable(inside, to.x, to.y) || key(from) === key(to)) return [];
  const cameFrom = new Map<number, Cell | null>([[key(from), null]]);
  const queue = [from];
  for (const at of queue) {
    if (key(at) === key(to)) break;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const next = { x: at.x + dx, y: at.y + dy };
      if (!roomWalkable(inside, next.x, next.y) || cameFrom.has(key(next))) continue;
      cameFrom.set(key(next), at);
      queue.push(next);
    }
  }
  if (!cameFrom.has(key(to))) return [];
  const path: Cell[] = [];
  for (let at: Cell | null = to; at && key(at) !== key(from); at = cameFrom.get(key(at)) ?? null) {
    path.push(at);
  }
  return path.reverse();
}

// -------------------------------------------------------------------- drawing

type Draw = (
  c: Ctx2D,
  x: number,
  y: number,
  accent: string,
  same: (dx: number, dy: number) => boolean,
) => void;
const cloth = [P.blue, P.red, P.green, P.violet, P.gold] as const;
const FURNITURE: Record<string, Draw> = {
  '=': (c, x, y, a, same) => {
    box(c, shade(a, -0.25), x, y, 16, 16);
    box(c, shade(a, -0.1), x + 2, y + 2, 12, 12);
    if (!same(0, -1)) box(c, shade(a, 0.3), x, y + 1, 16, 1);
    if (!same(0, 1)) box(c, shade(a, 0.3), x, y + 14, 16, 1);
  },
  C: (c, x, y, a) => {
    box(c, shade(a, -0.4), x, y + 4, 16, 12);
    box(c, shade(P.sand, -0.1), x, y, 16, 5);
    box(c, shade(P.sand, 0.3), x, y, 16, 1);
    box(c, shade(a, -0.2), x + 2, y + 7, 12, 6);
  },
  D: (c, x, y) => {
    box(c, P.clay, x, y + 6, 16, 8);
    box(c, P.soil, x, y + 12, 16, 3);
    box(c, P.ink, x + 3, y - 2, 10, 8);
    box(c, P.sky, x + 4, y - 1, 8, 5);
    box(c, P.mist, x + 4, y + 8, 8, 2);
  },
  T: (c, x, y, _a, same) => {
    box(c, P.clay, x, y + 2, 16, 14);
    if (!same(0, -1)) box(c, shade(P.clay, 0.25), x, y + 2, 16, 1);
    if (!same(0, 1)) box(c, P.soil, x, y + 13, 16, 3);
    if (same(1, 0)) box(c, P.paper, x + 11, y + 6, 4, 3);
  },
  h: (c, x, y, a) => {
    box(c, shade(a, -0.5), x + 3, y + 3, 10, 11);
    box(c, shade(a, -0.15), x + 4, y + 6, 8, 5);
  },
  B: (c, x, y, _a, same) => {
    const below = same(0, 1);
    const above = same(0, -1);
    // Two next to each other are one wide bed under one blanket.
    const [l, r] = [same(-1, 0) ? 0 : 1, same(1, 0) ? 16 : 15];
    const blanket = cloth[(x / 16 - (same(-1, 0) ? 1 : 0)) % 5]!;
    box(c, P.soil, x + l, y, r - l, 16);
    box(c, blanket, x + l * 2, above ? y : y + 7, r - l * 3 + (r === 16 ? 0 : 1), above ? 14 : 9);
    if (!above) {
      box(c, P.paper, x + 2, y + 1, 12, 6);
      box(c, P.mist, x + 4, y + 2, 8, 3);
    }
    if (!below) box(c, P.soil, x + l, y + 14, r - l, 2);
  },
  M: (c, x, y) => {
    box(c, P.steel, x + 1, y, 14, 16);
    box(c, P.paper, x + 2, y + 1, 12, 12);
    box(c, P.sky, x + 2, y + 6, 12, 7);
    box(c, P.red, x + 7, y + 8, 2, 4);
    box(c, P.red, x + 6, y + 9, 4, 2);
  },
  O: (c, x, y, a) => {
    box(c, shade(a, -0.5), x, y + 2, 16, 13);
    box(c, shade(a, -0.2), x + 1, y + 6, 14, 7);
    box(c, shade(a, 0.1), x + 1, y + 3, 14, 3);
  },
  S: (c, x, y) => {
    box(c, P.steel, x, y - 4, 16, 20);
    for (let row = 0; row < 3; row++) {
      box(c, P.ink, x + 1, y - 3 + row * 6, 14, 5);
      for (let i = 0; i < 4; i++) {
        const tint = [P.red, P.gold, P.mint, P.sky, P.orange, P.rose][(x / 16 + row * 2 + i) % 6]!;
        box(c, tint, x + 2 + i * 3, y - 2 + row * 6, 2, 4);
      }
    }
  },
  K: (c, x, y) => {
    box(c, P.soil, x, y - 6, 16, 22);
    for (let row = 0; row < 3; row++) {
      box(c, P.ink, x + 1, y - 5 + row * 7, 14, 6);
      for (let i = 0; i < 6; i++) {
        const tint = [P.brick, P.teal, P.gold, P.violet, P.moss][(x / 16 + row + i * 2) % 5]!;
        box(c, tint, x + 2 + i * 2, y - 4 + row * 7 + (i % 3 === 0 ? 1 : 0), 2, 5);
      }
    }
  },
  F: (c, x, y) => {
    box(c, P.mist, x, y - 4, 16, 20);
    box(c, P.stone, x, y + 4, 16, 1);
    box(c, P.steel, x + 2, y + 7, 12, 7);
    if ((x / 16) % 3 === 0) {
      box(c, P.ink, x + 2, y - 3, 5, 3);
      box(c, P.ink, x + 9, y - 3, 5, 3);
      box(c, P.orange, x + 3, y - 2, 3, 1);
    } else box(c, P.sky, x + 4, y - 2, 8, 4);
  },
  V: (c, x, y, a) => {
    box(c, shade(a, -0.4), x + 1, y - 8, 14, 23);
    box(c, P.ink, x + 3, y - 6, 8, 12);
    box(c, P.sky, x + 4, y - 5, 6, 4);
    box(c, P.gold, x + 12, y - 2, 2, 2);
    box(c, P.ink, x + 3, y + 9, 10, 3);
  },
  E: (c, x, y) => {
    box(c, P.clay, x, y, 16, 15);
    box(c, shade(P.clay, -0.3), x, y + 13, 16, 3);
    box(c, shade(P.clay, 0.2), x + 1, y + 1, 14, 2);
    box(c, P.sand, x + 6, y + 1, 4, 12);
  },
  G: (c, x, y, a) => {
    box(c, P.ink, x + 2, y - 6, 2, 21);
    box(c, P.ink, x + 12, y - 6, 2, 21);
    box(c, P.stone, x, y - 5, 16, 2);
    box(c, a, x - 1 + 1, y - 8, 3, 8);
    box(c, a, x + 13, y - 8, 3, 8);
    box(c, P.slate, x + 5, y + 5, 6, 10);
  },
  P: (c, x, y) => {
    box(c, P.brick, x + 4, y + 8, 8, 7);
    box(c, P.moss, x + 2, y - 4, 12, 12);
    box(c, P.green, x + 4, y - 7, 6, 11);
    box(c, P.mint, x + 5, y - 4, 2, 3);
  },
  L: (c, x, y) => {
    c.globalAlpha = 0.25;
    box(c, P.gold, x - 4, y - 10, 24, 22);
    c.globalAlpha = 1;
    box(c, P.gold, x + 3, y - 6, 10, 7);
    box(c, P.ink, x + 7, y + 1, 2, 12);
    box(c, P.ink, x + 4, y + 13, 8, 2);
  },
  Q: (c, x, y, _a, same) => {
    box(c, P.ink, x, y - 10, 16, 20);
    box(c, P.blue, x + (same(-1, 0) ? 0 : 2), y - 8, same(-1, 0) && same(1, 0) ? 16 : 14, 14);
    box(c, P.sky, x + 3, y - 5, 7, 1);
    box(c, P.gold, x + 5, y - 1, 6, 1);
  },
  A: (c, x, y, a) => {
    box(c, P.soil, x + 1, y - 7, 14, 14);
    box(c, P.sky, x + 2, y - 6, 12, 7);
    box(c, P.green, x + 2, y + 1, 12, 5);
    box(c, a, x + 6, y - 2, 5, 5);
    box(c, P.soil, x + 3, y + 7, 2, 8);
    box(c, P.soil, x + 11, y + 7, 2, 8);
  },
  u: (c, x, y) => {
    drawCar(c, [P.red, P.teal, P.gold][Math.floor(x / 80) % 3]!, x, y - 2);
  },
  v: () => undefined,
  '#': (c, x, y) => {
    for (let i = 0; i < 4; i++) box(c, P.steel, x + 1 + i * 4, y - 14, 2, 28);
    box(c, P.mist, x, y - 14, 16, 2);
    box(c, P.slate, x, y + 12, 16, 3);
  },
  Y: (c, x, y) => {
    box(c, P.mist, x + 2, y - 2, 12, 8);
    box(c, P.steel, x + 4, y, 8, 4);
    box(c, P.ink, x + 7, y - 5, 2, 4);
  },
  '%': (c, x, y, _a, same) => {
    box(c, P.sand, x, y - 8, 16, 24);
    box(c, shade(P.sand, 0.35), x, y - 8, 16, 3);
    if (!same(0, 1)) {
      box(c, shade(P.sand, -0.2), x, y + 2, 16, 14);
      box(c, shade(P.sand, -0.5), x, y + 14, 16, 2);
    } else box(c, shade(P.sand, 0.15), x, y - 5, 16, 21);
  },
  H: (c, x, y) => {
    box(c, P.mist, x, y - 8, 16, 24);
    box(c, P.sky, x + 2, y - 6, 12, 19);
    box(c, P.paper, x + 4, y - 4, 2, 15);
    box(c, P.steel, x + 9, y - 5, 4, 3);
    box(c, P.steel, x, y + 13, 16, 3);
  },
  t: (c, x, y) => {
    box(c, P.mist, x + 3, y - 3, 10, 6);
    box(c, P.paper, x + 4, y + 3, 8, 9);
    box(c, P.sky, x + 6, y + 5, 4, 4);
  },
  I: (c, x, y) => {
    box(c, P.ink, x, y - 6, 16, 20);
    box(c, P.soil, x + 1, y - 5, 14, 8);
    box(c, P.paper, x + 1, y + 4, 14, 5);
    for (let i = 0; i < 4; i++) box(c, P.ink, x + 3 + i * 3, y + 4, 1, 3);
  },
  U: (c, x, y) => {
    box(c, P.soil, x, y + 7, 16, 8);
    box(c, P.ink, x, y - 5, 16, 13);
    box(c, P.blue, x + 1, y - 4, 14, 11);
    box(c, P.orange, x + 4, y - 1, 3, 2);
    box(c, P.gold, x + 9, y + 2, 3, 2);
    box(c, P.green, x + 13, y + 1, 1, 6);
  },
  ',': (c, x, y) => {
    box(c, P.stone, x, y, 16, 16);
    box(c, shade(P.stone, 0.15), x + 1, y + 1, 14, 14);
  },
  '~': (c, x, y, _a, same) => {
    box(c, P.blue, x, y, 16, 16);
    if (!same(0, -1)) box(c, P.paper, x, y, 16, 2);
    box(c, P.sky, x + 2 + ((x / 16) % 3) * 3, y + 6, 5, 1);
    box(c, P.sky, x + 8 - ((y / 16) % 3) * 3, y + 11, 4, 1);
  },
  W: (c, x, y) => {
    box(c, P.sky, x + 4, y - 6, 8, 9);
    box(c, P.paper, x + 3, y + 3, 10, 12);
    box(c, P.red, x + 5, y + 6, 2, 2);
    box(c, P.blue, x + 9, y + 6, 2, 2);
  },
};

export function drawRoom(c: Ctx2D, inside: Interior): void {
  const { room: look, w: ROOM_W, h: ROOM_H, door, empty } = inside;
  const { floor, wall, accent, plan, tiled } = look;
  c.imageSmoothingEnabled = false;
  const w = ROOM_W * TILE;
  const h = ROOM_H * TILE;
  box(c, P.ink, 0, 0, w, h);
  box(c, floor, TILE, TILE, w - TILE * 2, h - TILE * 2);
  for (let y = 1; y < ROOM_H - 1; y++) {
    for (let x = 1; x < ROOM_W - 1; x++) {
      if (tiled) {
        if ((x + y) % 2 === 0) box(c, shade(floor, 0.1), x * TILE, y * TILE, TILE, TILE);
      } else {
        for (let i = 0; i < 2; i++) {
          box(c, shade(floor, -0.12), x * TILE, y * TILE + i * 8, TILE, 1);
          if ((x + i + y) % 3 === 0)
            box(c, shade(floor, -0.12), x * TILE + 7, y * TILE + i * 8, 1, 8);
        }
      }
    }
  }
  // Back wall with a skirting board and windows
  box(c, shade(wall, -0.25), TILE, 0, w - TILE * 2, TILE * 2 - 4);
  box(c, shade(wall, -0.1), TILE, 2, w - TILE * 2, TILE * 2 - 10);
  box(c, shade(wall, -0.5), TILE, TILE * 2 - 6, w - TILE * 2, 3);
  for (let x = 2; x < ROOM_W - 2; x += 4) {
    box(c, P.paper, x * TILE + 3, 4, 26, 13);
    box(c, P.sky, x * TILE + 5, 6, 22, 9);
    box(c, P.paper, x * TILE + 15, 6, 2, 9);
  }
  // The way out
  const dx = door.x * TILE;
  box(c, floor, dx, (ROOM_H - 1) * TILE, TILE, TILE);
  box(c, shade(accent, -0.3), dx - 6, (ROOM_H - 1) * TILE - 7, 28, 9);
  box(c, accent, dx - 4, (ROOM_H - 1) * TILE - 5, 24, 5);
  // Room for something: a chalk outline on the floor.
  c.globalAlpha = 0.22;
  for (const { x, y, letter } of empty) {
    const next = (dx: number, dy: number): boolean =>
      empty.some((e) => e.letter === letter && e.x === x + dx && e.y === y + dy);
    const [px, py] = [x * TILE, y * TILE];
    if (!next(0, -1)) box(c, P.paper, px, py, 16, 1);
    if (!next(0, 1)) box(c, P.paper, px, py + 15, 16, 1);
    if (!next(-1, 0)) box(c, P.paper, px, py, 1, 16);
    if (!next(1, 0)) box(c, P.paper, px + 15, py, 1, 16);
  }
  c.globalAlpha = 1;
  plan.forEach((row, py) => {
    [...row].forEach((letter, px) => {
      FURNITURE[letter]?.(
        c,
        (px + 1) * TILE,
        (py + 2) * TILE,
        accent,
        (sx, sy) => plan[py + sy]?.[px + sx] === letter,
      );
    });
  });
}
