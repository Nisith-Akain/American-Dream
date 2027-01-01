import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildGameData, type GameData } from '../src/data/schemas/index.ts';

const root = fileURLToPath(new URL('../src/data/', import.meta.url));
const read = (path: string): unknown => JSON.parse(readFileSync(root + path, 'utf8'));
const readAll = (folder: string, wanted: (file: string) => boolean): unknown[] =>
  readdirSync(root + folder)
    .filter((file) => file.endsWith('.json') && wanted(file))
    .map((file) => read(`${folder}/${file}`));

/** The same data as the browser gets, read from disk for command-line tools. */
export function loadGameDataFromDisk(): GameData {
  return buildGameData({
    cities: readAll('cities', () => true),
    national: read('national.json'),
    // A tuning experiment can point to another file without touching the real one.
    balance: process.env['BALANCE_FILE']
      ? JSON.parse(readFileSync(process.env['BALANCE_FILE'], 'utf8'))
      : read('balance.json'),
    jobs: readAll('jobs', (file) => file !== 'gigs.json').flat(),
    gigs: readAll('jobs', (file) => file === 'gigs.json').flat(),
    npcs: readAll('npcs', (file) => file.startsWith('characters')).flat(),
    dialogue: readAll('npcs', (file) => file.startsWith('dialogue')).flat(),
    events: readAll('events', () => true).flat(),
    homes: read('homes.json') as unknown[],
    trips: read('trips.json') as unknown[],
    stocks: read('stocks.json') as unknown[],
    cars: read('cars.json') as unknown[],
    goods: read('goods.json') as unknown[],
    spots: read('spots.json') as unknown[],
    stores: read('stores.json') as unknown[],
    projects: read('projects.json') as unknown[],
    residents: read('residents.json'),
  });
}
