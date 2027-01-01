/** "Where to?": finds places, things for sale, cars, jobs and people from a few typed letters. */
import { BLOCK_H, BLOCK_W, districtAt, nearest, placeName, type Cell } from '../game/map.ts';
import type { GameData } from '../data/schemas/index.ts';
import { formatMoney } from '../sim/core/prices.ts';
import type { GameState, HomeLot, PlaceId } from '../sim/core/types.ts';
import { PLACE_IDS } from '../sim/core/types.ts';
import { npcPlace } from '../sim/npc/npcSystem.ts';

/** What people call a place, or go there for. Only things that can really be done there. */
const WORDS: Record<PlaceId, string> = {
  shelter: 'bed sleep free food meal shower night',
  labor_office: 'day labor work cash today temp',
  diner: 'food eat meal breakfast lunch dinner hungry',
  park: 'rest bench cans outside',
  library: 'study learn books read skills',
  clinic: 'doctor nurse sick health medicine',
  bank: 'account savings loan mortgage business invest fund card atm',
  loan_shop: 'pawn sell payday loan borrow',
  market: 'food groceries clothes phone laundry haircut shop store supermarket',
  motel: 'bed sleep room night',
  apartments: 'rent flat studio room lease landlord',
  offices: 'office clerk work',
  county: 'id card license papers government benefits help',
  bus_stop: 'bus pass ride',
  realty: 'house home buy real estate mortgage property',
  airport: 'vacation trip travel holiday fly flight plane',
  college: 'class course university',
  hospital: 'emergency doctor nurse',
  cafe: 'coffee tea cake',
  gym: 'exercise train boxing fitness workout',
  mall: 'shop shopping store clothes electronics gifts jewelry toys',
  warehouse: 'packing storage',
  hotel: 'front desk',
  tower: 'office software',
  theater: 'movie cinema film show',
  restaurant: 'food eat dinner date',
  gun_shop: 'gun weapon spray',
  police: 'cops permit officer',
  car_lot: 'buy a car vehicle auto dealer truck van sell',
  school: 'teacher classroom',
  courthouse: 'court judge',
  fire_station: 'fire medic',
  pharmacy: 'medicine drugstore vitamins',
  laundromat: 'laundry wash',
  post_office: 'mail stamps letter',
  gas_station: 'gas fuel snacks',
  garage: 'mechanic repair tires',
  barber: 'hair haircut',
  museum: 'art exhibit',
  stadium: 'sport game ball tickets',
  nightclub: 'club dance bar music',
  factory: 'assembly plant',
  port: 'docks ship harbor',
  radio: 'station broadcast',
  farm: 'vegetables fields',
  home: 'house bed sleep',
};

export interface Hit {
  key: string;
  label: string;
  note: string;
  /** Null for someone who is not around just now. */
  place: PlaceId | null;
}
export interface Finder {
  state: Readonly<GameState>;
  data: GameData;
  from: Cell;
  home: HomeLot | null;
  /** Where the player is, which is no answer to "where to". */
  at: PlaceId | null;
}

/** A walk, in blocks. */
export const blocksAway = (from: Cell, to: Cell): number =>
  Math.round(Math.abs(from.x - to.x) / BLOCK_W + Math.abs(from.y - to.y) / BLOCK_H);
export const farWords = (blocks: number): string =>
  blocks === 0 ? 'right here' : blocks === 1 ? '1 block away' : `${blocks} blocks away`;

const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9 ]/g, '')
    .trim();
/** How well a text fits: the whole name, its beginning, or a word in it. 0 is not at all. */
function fit(text: string, query: string): number {
  const name = plain(text);
  if (name === query) return 4;
  if (name.startsWith(query)) return 3;
  if (name.split(' ').some((word) => word.startsWith(query))) return 2;
  return query.length > 2 && name.includes(query) ? 1 : 0;
}

export function placeHit({ from, home }: Finder, id: PlaceId): Hit {
  const { door } = nearest(id, from, home);
  const note = `${districtAt(door)}, ${farWords(blocksAway(from, door))}`;
  return { key: `go-${id}`, label: placeName(id), note, place: id };
}

/** Filler that people type anyway: "go to the mall". */
const FILLER = /^(?:(?:go|take me|walk|drive|get|find|where is|buy|to|the|an?|some) )+/;

export function find(finder: Finder, typed: string, most = 7): Hit[] {
  const { state, data, from, home, at } = finder;
  const whole = plain(typed);
  const query = whole.replace(FILLER, '');
  if (query === '') return [];
  const hits: { hit: Hit; score: number }[] = [];
  const places = PLACE_IDS.filter(
    (id) => id !== at && (id !== 'home' || state.player.housing.id === 'owned'),
  );
  const away = (id: PlaceId): number => blocksAway(from, nearest(id, from, home).door);
  for (const id of places) {
    const named = fit(placeName(id), query);
    const meant = Math.max(...WORDS[id].split(' ').map((word) => fit(word, query)));
    const score = named > 0 ? 10 + named : meant >= 3 ? 4 + meant : 0;
    if (score > 0) hits.push({ hit: placeHit(finder, id), score: score - away(id) / 200 });
  }
  const closest = (ids: readonly PlaceId[]): PlaceId =>
    ids.reduce((best, id) => (id === at || (best !== at && away(id) < away(best)) ? id : best));
  const price = (dollars: number): string =>
    formatMoney(Math.round(dollars * 100 * state.economy.priceIndex));
  for (const good of data.goods) {
    const score = fit(good.name, query);
    if (score === 0) continue;
    const place = closest(good.places as PlaceId[]);
    const note = `${price(good.price)}, ${place === at ? 'right here' : `at the ${placeName(place).toLowerCase()}, ${farWords(away(place))}`}`;
    hits.push({ hit: { key: `good-${good.id}`, label: good.name, note, place }, score: score + 3 });
  }
  for (const car of data.cars) {
    const score = fit(car.name, query);
    if (score === 0) continue;
    const note = `${price(car.price)}, at the car lot, ${farWords(away('car_lot'))}`;
    hits.push({ hit: { key: `car-${car.id}`, label: car.name, note, place: 'car_lot' }, score });
  }
  for (const job of data.jobs) {
    const score = fit(job.title, query);
    if (score === 0) continue;
    const note = `Job at ${job.employer}, ${farWords(away(job.place))}`;
    hits.push({ hit: { key: `job-${job.id}`, label: job.title, note, place: job.place }, score });
  }
  for (const def of data.npcs) {
    const npc = state.npcs[def.id]!;
    const score = npc.met && !npc.gone ? fit(def.name, query) : 0;
    if (score === 0) continue;
    const place = npcPlace(def, state.hour);
    const note =
      place === null ? 'Not around at this hour' : `Now at the ${placeName(place).toLowerCase()}`;
    hits.push({ hit: { key: `npc-${def.id}`, label: def.name, note, place }, score: score + 9 });
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map(({ hit }) => hit);
}

/** Before anything is typed: where most people want to go next. */
export function suggest(finder: Finder, goal: PlaceId | null): Hit[] {
  const { state, data, at } = finder;
  const { housing, job } = state.player;
  const work = data.jobs.find((one) => one.id === job?.id)?.place;
  const sleep: PlaceId | null =
    housing.id === 'owned' ? 'home' : housing.id === 'motel' ? 'motel' : null;
  const wanted: [PlaceId | null | undefined, string][] = [
    [goal, 'Your goal'],
    [work, 'Your job'],
    [sleep, 'Your bed'],
    [housing.id === 'street' || housing.id === 'shelter' ? 'shelter' : null, 'A bed for tonight'],
    ['diner', 'Something to eat'],
    ['market', 'Groceries, clothes, a phone'],
    ['mall', 'Shopping'],
    ['car_lot', 'Buy a car'],
  ];
  const seen = new Set<PlaceId | null | undefined>([at, null, undefined]);
  return wanted.flatMap(([id, why]) => {
    if (seen.has(id)) return [];
    seen.add(id);
    const hit = placeHit(finder, id!);
    return [{ ...hit, note: `${why}. ${hit.note}` }];
  });
}
