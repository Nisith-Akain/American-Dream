import { buildGameData, type GameData } from './schemas/index.ts';

/** Finds every data file at build time. Adding a file is enough; no code changes needed. */
export function loadGameData(): GameData {
  const cities = import.meta.glob('./cities/*.json', { eager: true, import: 'default' });
  const jobs = import.meta.glob<unknown[]>(['./jobs/*.json', '!./jobs/gigs.json'], {
    eager: true,
    import: 'default',
  });
  const gigs = import.meta.glob<unknown[]>('./jobs/gigs.json', { eager: true, import: 'default' });
  const npcs = import.meta.glob<unknown[]>('./npcs/characters*.json', {
    eager: true,
    import: 'default',
  });
  const dialogue = import.meta.glob<unknown[]>('./npcs/dialogue*.json', {
    eager: true,
    import: 'default',
  });
  const events = import.meta.glob<unknown[]>('./events/*.json', { eager: true, import: 'default' });
  const homes = import.meta.glob<unknown[]>('./homes.json', { eager: true, import: 'default' });
  const trips = import.meta.glob<unknown[]>('./trips.json', { eager: true, import: 'default' });
  const stocks = import.meta.glob<unknown[]>('./stocks.json', { eager: true, import: 'default' });
  const cars = import.meta.glob<unknown[]>('./cars.json', { eager: true, import: 'default' });
  const goods = import.meta.glob<unknown[]>('./goods.json', { eager: true, import: 'default' });
  const spots = import.meta.glob<unknown[]>('./spots.json', { eager: true, import: 'default' });
  const stores = import.meta.glob<unknown[]>('./stores.json', { eager: true, import: 'default' });
  const projects = import.meta.glob<unknown[]>('./projects.json', {
    eager: true,
    import: 'default',
  });
  const single = import.meta.glob('./{national,balance,residents}.json', {
    eager: true,
    import: 'default',
  });
  return buildGameData({
    cities: Object.values(cities),
    national: single['./national.json'],
    balance: single['./balance.json'],
    residents: single['./residents.json'],
    jobs: Object.values(jobs).flat(),
    gigs: Object.values(gigs).flat(),
    npcs: Object.values(npcs).flat(),
    dialogue: Object.values(dialogue).flat(),
    events: Object.values(events).flat(),
    homes: Object.values(homes).flat(),
    trips: Object.values(trips).flat(),
    stocks: Object.values(stocks).flat(),
    cars: Object.values(cars).flat(),
    goods: Object.values(goods).flat(),
    spots: Object.values(spots).flat(),
    stores: Object.values(stores).flat(),
    projects: Object.values(projects).flat(),
  });
}
