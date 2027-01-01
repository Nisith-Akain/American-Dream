import { describe, expect, it } from 'vitest';
import { loadGameData } from '../data/load.ts';
import { interiorOf, standFor, type Dwelling } from '../game/rooms.ts';
import { createGame } from '../sim/core/newGame.ts';
import { PLACE_IDS, type PlaceId } from '../sim/core/types.ts';
import { resumeRun } from '../sim/index.ts';
import { direct, placeOptions, thingsIn, type Thing } from './things.ts';

const data = loadGameData();
const INDOORS = PLACE_IDS.filter((id) => !['park', 'bus_stop', 'home'].includes(id));

function look(
  place: PlaceId,
  change: (state: ReturnType<typeof createGame>) => void = () => undefined,
): { things: Map<number, Thing>; missing: string[] } {
  const state = createGame(data, { seed: 'things', cityId: 'phoenix', name: 'T', sprite: 0 });
  state.hour = 10;
  state.finance.cash = 1e8;
  state.player.place = place;
  state.player.outside = false;
  change(state);
  const engine = resumeRun(data, state);
  const { housing, things: goods } = state.player;
  const home = data.homes.find((one) => one.id === housing.homeId);
  const who: Dwelling = {
    ...{ homeId: home?.id ?? null, kind: home?.kind ?? null, housing: housing.id },
    goods: Object.keys(goods),
  };
  const inside = interiorOf(place, who)!;
  const options = engine.getActions();
  const things = thingsIn(state, inside, place, options, (f) =>
    Boolean(standFor(inside, f, inside.door)),
  );
  const found = new Set([...things.values()].flatMap((t) => t.options));
  const missing = placeOptions(state, options, place)
    .filter((o) => !found.has(o))
    .map((o) => o.label);
  return { things, missing };
}

describe('things to use', () => {
  it.each(INDOORS)('%s: everything that can be done there is done at something', (place) => {
    expect(look(place).missing).toEqual([]);
  });

  it('puts sleep in the bed, dinner on the stove and a wash in the shower', () => {
    const { things } = look('home', (state) => {
      const home = data.homes[1]!;
      Object.assign(state.player.housing, { id: 'owned', homeId: home.id, homeValue: 1e7 });
      state.player.mealsAtHome = 5;
      state.player.needs.food = 40;
      state.player.needs.hygiene = 40;
      state.player.needs.sleep = 40;
      state.hour = 22;
    });
    const at = (title: string): Thing => [...things.values()].find((t) => t.title === title)!;
    expect(direct(at('Bed'))?.action).toEqual({ type: 'sleep', where: 'home' });
    expect(direct(at('Stove'))?.action).toEqual({ type: 'eat', meal: 'home' });
    expect(direct(at('Shower'))?.action).toEqual({ type: 'wash', where: 'home' });
  });

  it('lays goods out over the shelves of a shop', () => {
    const { things } = look('mall');
    const shelves = [...things.values()].filter((t) => t.title === 'Shelf');
    expect(shelves.length).toBeGreaterThan(3);
    const sold = shelves.flatMap((t) => t.options.filter((o) => o.action.type === 'buy'));
    expect(new Set(sold).size).toBe(sold.length);
  });

  it('never commits a crime on a single press', () => {
    for (const place of INDOORS) {
      for (const thing of look(place).things.values()) {
        expect(direct(thing)?.group).not.toBe('crime');
      }
    }
  });
});
