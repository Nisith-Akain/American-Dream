import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildGameData, type RawGameData } from './schemas/index.ts';

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const all = (folder: string, wanted: (file: string) => boolean): unknown[] =>
  readdirSync(new URL(folder, import.meta.url))
    .filter((file) => file.endsWith('.json') && wanted(file))
    .flatMap((file) => read(`${folder}/${file}`));

const raw: RawGameData = {
  cities: all('./cities', () => true),
  national: read('./national.json'),
  balance: read('./balance.json'),
  jobs: all('./jobs', (f) => f !== 'gigs.json'),
  gigs: all('./jobs', (f) => f === 'gigs.json'),
  npcs: all('./npcs', (f) => f.startsWith('characters')),
  dialogue: all('./npcs', (f) => f.startsWith('dialogue')),
  events: all('./events', () => true),
  homes: read('./homes.json') as unknown[],
  trips: read('./trips.json') as unknown[],
  stocks: read('./stocks.json') as unknown[],
  cars: read('./cars.json') as unknown[],
  goods: read('./goods.json') as unknown[],
  spots: read('./spots.json') as unknown[],
  stores: read('./stores.json') as unknown[],
  projects: read('./projects.json') as unknown[],
  residents: read('./residents.json'),
};

type Entry = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A copy of the data with the first entry of one kind damaged. Returns its id too. */
function damage(
  kind: Exclude<keyof RawGameData, 'national' | 'balance' | 'residents'>,
  edit: (e: Entry) => void,
) {
  const copy = structuredClone(raw);
  const entry = copy[kind][0] as Entry;
  const id = entry['id'] as string;
  edit(entry);
  return { copy, id };
}

describe('data files', () => {
  it.each([
    'cities',
    'jobs',
    'gigs',
    'npcs',
    'dialogue',
    'events',
    'homes',
    'trips',
    'stocks',
    'spots',
    'stores',
    'projects',
  ] as const)('refuses to start when no %s are found', (kind) => {
    expect(() => buildGameData({ ...structuredClone(raw), [kind]: [] })).toThrow(
      `no ${kind} were found`,
    );
  });

  it('load as they are', () => {
    expect(() => buildGameData(structuredClone(raw))).not.toThrow();
  });

  const cases: [string, Parameters<typeof damage>[0], (e: Entry) => void, RegExp][] = [
    ['a missing field', 'cities', (e) => delete e['minimumWage'], /minimumWage/],
    ['an unknown field', 'cities', (e) => (e['mayor'] = 'x'), /mayor/],
    [
      'an unsourced figure not marked as an estimate',
      'cities',
      (e) => Object.assign(e['minimumWage'], { isEstimate: false, sourceUrl: null }),
      /sourceUrl/,
    ],
    ['a wrong type', 'jobs', (e) => (e['startHour'] = 'nine'), /startHour/],
    ['an unknown place', 'gigs', (e) => (e['place'] = 'moon'), /place/],
    ['a trait out of range', 'npcs', (e) => (e['traits'].honesty = 2), /honesty/],
    ['a link to nobody', 'npcs', (e) => (e['links'] = [{ to: 'nobody', strength: 1 }]), /nobody/],
    ['a line for nobody', 'dialogue', (e) => (e['npc'] = 'nobody'), /nobody/],
    ['an unknown fact', 'events', (e) => (e['conditions'] = [['mana', '>=', 1]]), /unknown fact/],
    [
      'a chain to nowhere',
      'events',
      (e) =>
        e['choices'][0].outcomes[0].effects.push({
          type: 'schedule',
          event: 'no_such_event',
          minDays: 1,
          maxDays: 2,
        }),
      /no_such_event/,
    ],
  ];

  it.each(cases)('reject %s, naming the entry and the problem', (_, kind, edit, problem) => {
    const { copy, id } = damage(kind, edit);
    expect(() => buildGameData(copy)).toThrow(id);
    expect(() => buildGameData(copy)).toThrow(problem);
  });

  it('reject two entries with one id', () => {
    const copy = structuredClone(raw);
    copy.jobs.push(structuredClone(copy.jobs[0]));
    expect(() => buildGameData(copy)).toThrow((copy.jobs[0] as Entry)['id']);
  });
});
