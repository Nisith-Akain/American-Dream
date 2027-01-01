/** What each piece of furniture is for: the actions of a place, handed out to the things in it. */
import type { Fixture, Interior } from '../game/rooms.ts';
import { formatMoney } from '../sim/core/prices.ts';
import { bedPlace } from '../sim/core/status.ts';
import type { ActionOption, ActionType, GameState, PlaceId } from '../sim/core/types.ts';

export type ThingScreen = 'money' | 'people' | 'you' | 'stores' | 'news' | 'shop' | 'cars' | 'jobs';
export interface Thing {
  /** What the sign over it says. */
  text: string;
  title: string;
  options: ActionOption[];
  /** A window it opens, next to its actions or instead of them. */
  screen: { name: ThingScreen; label: string } | null;
}

const NAMES: Record<string, string> = {
  ...{ C: 'Counter', D: 'Desk', T: 'Table', B: 'Bed', M: 'Exam bed', O: 'Sofa', S: 'Shelf' },
  ...{ K: 'Shelves', F: 'Stove', V: 'Machine', E: 'Crates', G: 'Weights', Y: 'Sink' },
  ...{ H: 'Shower', t: 'Toilet', Q: 'Screen', A: 'Picture', I: 'Piano', U: 'Aquarium' },
  ...{ L: 'Lamp', W: 'Water cooler', u: 'Car' },
};

/** Where to do something, best first. What is not here is done at the counter. */
const WHERE: Partial<Record<ActionType, string>> = {
  ...{ sleep: 'BO', shelter_bed: 'B', wash: 'HYC', relax: 'QOKT', see_doctor: 'MC' },
  ...{ buy_groceries: 'S', buy_item: 'SC', study: 'KTDC', train: 'GC', gig: 'EFDC' },
  ...{ apply: 'CD', work: 'VDFKC', overtime: 'VDFKC', shoplift: 'S', buy_home: 'A' },
  ...{ start_business: 'DC', run_business: 'DC' },
};
const eating = (meal: string): string =>
  meal === 'home' ? 'F' : meal === 'restaurant' ? 'TC' : 'CF';
/** Where the one game of each place is played, when that is not the counter. */
const SPOT_AT: Partial<Record<PlaceId, string>> = {
  ...{ mall: 'V', market: 'C', gym: 'G', gun_shop: 'E', gas_station: 'V', theater: 'Q' },
  ...{ stadium: 'C', nightclub: 'Q', farm: 'P', restaurant: 'F', laundromat: 'V', museum: 'A' },
  ...{ garage: 'E', radio: 'Q', port: 'E', airport: 'E', diner: 'F', library: 'K' },
  ...{ post_office: 'T', barber: 'Q', car_lot: 'D' },
};
/** What goods lie on, by place. Elsewhere they are on the shelves, or behind the counter. */
const GOODS_ON = 'SVKFEC';

const wanted = (option: ActionOption, place: PlaceId): string => {
  const { action } = option;
  if (action.type === 'eat') return eating(action.meal);
  // Day labor is handed out over the counter.
  if (action.type === 'gig' && place === 'labor_office') return 'CD';
  if (action.type === 'play_spot') return SPOT_AT[place] ?? 'C';
  return WHERE[action.type] ?? 'C';
};

/** The options that belong to a place, and so to something in it. */
export function placeOptions(
  state: Readonly<GameState>,
  options: readonly ActionOption[],
  place: PlaceId,
): ActionOption[] {
  const home = bedPlace(state) === place;
  return options.filter(({ action, group }) => {
    if (action.type === 'sleep') return home && action.where === 'home';
    if (action.type === 'wash') return action.where !== 'home' || home;
    if (action.type === 'eat' && action.meal === 'home') return home;
    if (action.type === 'work') return true;
    if (action.type === 'rob_store' || action.type === 'shoplift') return true;
    if (action.type === 'buy_car') return false;
    return group === 'place' || group === 'spot' || group === 'shop';
  });
}

const price = ({ cost }: ActionOption): string => (cost > 0 ? `  ${formatMoney(cost)}` : '');
/** What can be done now comes first, work that pays today before that, and crimes last. */
const first = ({ enabled, group, action }: ActionOption): number =>
  (enabled ? 4 : 0) + (action.type === 'gig' ? 2 : 0) + (group === 'crime' ? 0 : 1);
const short = (option: ActionOption): string => {
  if (option.action.type === 'sleep') return 'Sleep';
  if (option.action.type === 'work') return 'Start your shift';
  return option.label.replace(/ \(.*\)$/, '');
};

/** Hands every option to a fixture. By the fixture's number; things without a use are left out. */
export function thingsIn(
  state: Readonly<GameState>,
  inside: Interior,
  place: PlaceId,
  options: readonly ActionOption[],
  /** Only what can be walked up to. */
  reachable: (fixture: Fixture) => boolean,
): Map<number, Thing> {
  const usable = inside.fixtures.filter(reachable);
  const own = place === 'home' || bedPlace(state) === place;
  const held = new Map<number, ActionOption[]>();
  const give = (fixture: Fixture, option: ActionOption): void => {
    held.set(fixture.id, [...(held.get(fixture.id) ?? []), option]);
  };
  const having = (letters: string): Fixture[] => {
    for (const letter of letters) {
      const found = usable.filter((f) => f.letter === letter);
      if (found.length > 0) return found;
    }
    return [];
  };
  const spread: Record<string, ActionOption[]> = {};
  for (const option of placeOptions(state, options, place)) {
    const { type } = option.action;
    if (type === 'buy' || type === 'buy_home') {
      (spread[type] ??= []).push(option);
      continue;
    }
    // Every bed and shower will do, so nobody has to find the right one.
    const everywhere = [
      'sleep',
      'wash',
      'see_doctor',
      'train',
      'shoplift',
      'relax',
      'buy_groceries',
    ].includes(type);
    const at = having(wanted(option, place));
    const fixtures = at.length > 0 ? at : having('CDTKVES');
    if (everywhere) fixtures.forEach((fixture) => give(fixture, option));
    else if (fixtures[0]) give(fixtures[0], option);
  }
  // Goods are laid out over the shelves, in order, so the same thing is always in the same spot.
  for (const [type, all] of Object.entries(spread)) {
    const at = having(type === 'buy' ? GOODS_ON : 'ADC');
    if (at.length === 0) continue;
    const key = ({ action }: ActionOption): string =>
      action.type === 'buy_home' ? action.home : action.type === 'buy' ? action.good : '';
    const kinds = [...new Set(all.map(key))];
    const each = Math.ceil(kinds.length / at.length);
    for (const option of all) give(at[Math.floor(kinds.indexOf(key(option)) / each)]!, option);
  }

  const things = new Map<number, Thing>();
  const counter = having('CD')[0]?.id;
  const shop = options.some((o) => o.group === 'shop');
  for (const fixture of usable) {
    const list = (held.get(fixture.id) ?? []).sort((a, b) => first(b) - first(a));
    const lead = list[0];
    const name = NAMES[fixture.letter] ?? 'Look';
    const screen = screenOf(fixture, own, shop && fixture.id === counter);
    // A shelf that is only good for a crime nobody can commit right now is just a shelf.
    if (list.every((o) => o.group === 'crime' && !o.enabled) && !screen) continue;
    const goods = list.length > 1 && list.every((o) => o.action.type === 'buy');
    // A crime is on the list of a shelf, but the sign does not suggest it.
    const only = list.length === 1 && !screen && lead!.group !== 'crime' ? lead! : null;
    const text = only
      ? `${short(only)}${price(only)}`
      : goods
        ? `${short(list[0]!).replace(/^Buy (an? )?/i, '')} and more`
        : lead
          ? lead.enabled &&
            lead.group !== 'crime' &&
            (list.length <= 2 || own || lead.action.type === 'gig')
            ? short(lead)
            : name
          : screen!.label;
    things.set(fixture.id, { text, title: name, options: list, screen });
  }
  return things;
}

function screenOf({ letter }: Fixture, own: boolean, shopCounter: boolean): Thing['screen'] {
  if (own && letter === 'D') return { name: 'money', label: 'Go through the bills' };
  if (own && letter === 'Q') return { name: 'news', label: 'Watch the news' };
  if (own && letter === 'K') return { name: 'you', label: 'Look back on it all' };
  if (shopCounter) return { name: 'shop', label: 'See everything for sale' };
  return null;
}

/** Where the player should go in this room, if they came here for their goal: paid work, or the counter. */
export function goalThing(things: ReadonlyMap<number, Thing>): number | null {
  const open = [...things].filter(([, { options }]) =>
    options.some((o) => o.enabled && o.group === 'place'),
  );
  const paid = open.find(([, { options }]) =>
    options.some((o) => o.enabled && o.action.type === 'gig'),
  );
  const counter = open.find(([, { title }]) => title === 'Counter' || title === 'Desk');
  return (paid ?? counter ?? open[0])?.[0] ?? null;
}

/** Pressing once is enough when it can only mean one thing, costs nothing and is no crime. */
export function direct(thing: Thing): ActionOption | null {
  if (thing.screen || thing.options.length !== 1) return null;
  const [only] = thing.options;
  if (
    !only!.enabled ||
    only!.cost > 0 ||
    only!.group === 'crime' ||
    only!.action.type === 'move_out'
  )
    return null;
  return only!;
}
