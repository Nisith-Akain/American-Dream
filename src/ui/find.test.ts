import { describe, expect, it } from 'vitest';
import { loadGameData } from '../data/load.ts';
import { placeInfo } from '../game/map.ts';
import { createGame } from '../sim/core/newGame.ts';
import { PLACE_IDS } from '../sim/core/types.ts';
import { find, suggest, type Finder } from './find.ts';

const data = loadGameData();
const finder = (): Finder => ({
  state: createGame(data, { cityId: 'phoenix', seed: 'find' }),
  data,
  from: placeInfo('park').door,
  home: null,
  at: 'park',
});
const first = (typed: string): string | null | undefined => find(finder(), typed)[0]?.place;

describe('where to', () => {
  it('finds a place by its name, however it is typed', () => {
    for (const typed of ['mall', 'MALL', ' mal', 'go to the mall', 'the mall']) {
      expect(first(typed), typed).toBe('mall');
    }
    for (const id of PLACE_IDS.filter((one) => one !== 'home' && one !== 'park')) {
      expect(first(placeInfo(id).name), id).toBe(id);
    }
  });

  it('knows what people go there for', () => {
    const meant = { car: 'car_lot', 'buy a car': 'car_lot', doctor: 'clinic', vacation: 'airport' };
    for (const [typed, id] of Object.entries({ ...meant, movie: 'theater', gun: 'gun_shop' })) {
      expect(first(typed), typed).toBe(id);
    }
    const food = find(finder(), 'food').map((hit) => hit.place);
    expect(food).toContain('diner');
    expect(food).toContain('market');
  });

  it('finds things for sale, cars and jobs', () => {
    expect(find(finder(), 'telescope')[0]).toMatchObject({ label: 'Telescope', place: 'mall' });
    expect(find(finder(), 'tired sedan')[0]).toMatchObject({ place: 'car_lot' });
    expect(find(finder(), 'line cook')[0]?.note).toContain('Job at');
  });

  it('finds people only once they have been met', () => {
    const one = finder();
    const def = data.npcs[0]!;
    expect(find(one, def.name)).toEqual([]);
    one.state.npcs[def.id]!.met = true;
    expect(find(one, def.name)[0]?.label).toBe(def.name);
  });

  it('never sends the player where they already are, or to a home they do not own', () => {
    expect(find(finder(), 'park').map((hit) => hit.place)).not.toContain('park');
    expect(find(finder(), 'house').map((hit) => hit.place)).not.toContain('home');
    expect(find(finder(), 'zzzz')).toEqual([]);
    expect(find(finder(), '  ')).toEqual([]);
    const ideas = suggest(finder(), 'county').map((hit) => hit.place);
    expect(ideas[0]).toBe('county');
    expect(new Set(ideas).size).toBe(ideas.length);
  });
});
