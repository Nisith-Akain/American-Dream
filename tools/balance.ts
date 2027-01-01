/**
 * Plays full games without a browser and reports how they went.
 *   npm run balance                 300 runs per bot per city, writes docs/BALANCE.md
 *   npm run balance -- --runs 60    a quick look, printed only
 */
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import type { EndingId } from '../src/sim/core/types.ts';
import type { Job, Row } from './balanceWorker.ts';
import { BOT_IDS, type BotId } from './bots.ts';
import { loadGameDataFromDisk } from './loadData.ts';

const { values: args } = parseArgs({
  options: { runs: { type: 'string' }, seed: { type: 'string', default: 'balance' } },
});
const runs = Math.max(1, Number(args.runs ?? 300));
const official = args.runs === undefined || runs >= 300;
const cities = Object.keys(loadGameDataFromDisk().cities);
const GOOD: EndingId[] = ['stable', 'comfortable', 'rich', 'rich_alone'];
const RICH: EndingId[] = ['rich', 'rich_alone'];
const ORDER: EndingId[] = [
  'rich',
  'rich_alone',
  'comfortable',
  'stable',
  'paycheck',
  'broke_loved',
  'back_to_start',
  'collapsed',
  'walked_away',
];

async function play(): Promise<Row[]> {
  // Leaves a couple of cores free, so the machine stays usable.
  const workers = Math.max(1, Math.min(6, availableParallelism() - 2));
  const lanes: Job[][] = Array.from({ length: workers }, () => []);
  const size = Math.max(1, Math.ceil(runs / workers));
  let lane = 0;
  for (const bot of BOT_IDS) {
    for (const city of cities) {
      for (let from = 0; from < runs; from += size) {
        lanes[lane++ % workers]!.push({ bot, city, from, to: Math.min(runs, from + size) });
      }
    }
  }
  const rows: Row[] = [];
  await Promise.all(
    lanes
      .filter((jobs) => jobs.length > 0)
      .map(
        (jobs) =>
          new Promise<void>((resolve, reject) => {
            const worker = new Worker(new URL('./balanceWorker.ts', import.meta.url), {
              workerData: { jobs, prefix: args.seed },
            });
            worker.on('message', (more: Row[]) => rows.push(...more));
            worker.on('error', reject);
            worker.on('exit', (code) =>
              code === 0 ? resolve() : reject(new Error(`Worker exited with ${code}`)),
            );
          }),
      ),
  );
  return rows;
}

const quantile = (values: number[], q: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
};
const share = (rows: Row[], test: (row: Row) => boolean): number =>
  rows.length === 0 ? 0 : rows.filter(test).length / rows.length;
const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;
const usd = (value: number): string =>
  `${value < 0 ? '-' : ''}$${Math.abs(Math.round(value)).toLocaleString('en-US')}`;
const table = (head: string[], body: string[][]): string =>
  [
    `| ${head.join(' | ')} |`,
    `|${head.map(() => '---').join('|')}|`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
const tally = (rows: Row[], key: (row: Row) => string): [string, Row[]][] => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const name = key(row);
    const group = groups.get(name);
    if (group) group.push(row);
    else groups.set(name, [row]);
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length);
};

function report(rows: Row[], seconds: number): string {
  const of = (bot: BotId, city?: string): Row[] =>
    rows.filter((r) => r.bot === bot && (city === undefined || r.city === city));
  const good = (list: Row[]): number => share(list, (r) => GOOD.includes(r.ending));
  const rich = (list: Row[]): number => share(list, (r) => RICH.includes(r.ending));
  const collapsed = (list: Row[]): number => share(list, (r) => r.ending === 'collapsed');
  const lonely = (list: Row[]): number => share(list, (r) => r.ending === 'rich_alone');
  const [random, sensible, greedy] = [of('random'), of('sensible'), of('greedy')];
  const verdict = (ok: boolean): string => (ok ? 'met' : '**missed**');
  const targets = [
    [
      'Random reaches Stable or better',
      'under 5%',
      pct(good(random)),
      verdict(good(random) < 0.05),
    ],
    [
      'Sensible reaches Stable or better',
      '45-65%',
      pct(good(sensible)),
      verdict(good(sensible) >= 0.45 && good(sensible) <= 0.65),
    ],
    [
      'Sensible reaches Rich',
      '2-8%',
      pct(rich(sensible)),
      verdict(rich(sensible) >= 0.02 && rich(sensible) <= 0.08),
    ],
    [
      'Greedy reaches Rich more than Sensible',
      `over ${pct(rich(sensible))}`,
      pct(rich(greedy)),
      verdict(rich(greedy) > rich(sensible)),
    ],
    [
      'Greedy collapses far more',
      `over 2x ${pct(collapsed(sensible))}`,
      pct(collapsed(greedy)),
      verdict(collapsed(greedy) > collapsed(sensible) * 2),
    ],
    [
      'Greedy ends Rich and Alone far more',
      `over 2x ${pct(lonely(sensible))}`,
      pct(lonely(greedy)),
      verdict(lonely(greedy) > lonely(sensible) * 2 && lonely(greedy) > 0),
    ],
  ];
  const perCity = BOT_IDS.flatMap((bot) =>
    cities.map((city) => {
      const list = of(bot, city);
      const worth = list.map((r) => r.netWorth);
      return [
        bot,
        city,
        usd(quantile(worth, 0.1)),
        usd(quantile(worth, 0.5)),
        usd(quantile(worth, 0.9)),
        pct(good(list)),
        pct(rich(list)),
        pct(collapsed(list)),
        pct(share(list, (r) => r.evicted)),
      ];
    }),
  );
  const endings = ORDER.map((id) => [
    id,
    ...BOT_IDS.map((bot) => pct(share(of(bot), (r) => r.ending === id))),
  ]);
  const strategy = (key: (row: Row) => string): string[][] =>
    tally(
      sensible.filter((r) => r.ending !== 'collapsed'),
      key,
    ).map(([name, list]) => [
      name,
      String(list.length),
      usd(
        quantile(
          list.map((r) => r.netWorth),
          0.5,
        ),
      ),
      pct(good(list)),
      pct(rich(list)),
    ]);
  const failing = [...sensible, ...greedy].filter((r) => !GOOD.includes(r.ending));
  const causes = tally(failing, (r) => r.lastCause || 'Low income, no single disaster')
    .slice(0, 10)
    .map(([cause, list]) => [cause, String(list.length), pct(list.length / failing.length)]);
  const byCity = cities.map((city) => good(of('sensible', city)));
  const housed = sensible.filter((r) => r.firstHome !== null).map((r) => r.firstHome!);
  return `# Balance report

Written by \`npm run balance\`. ${runs} runs per bot per city, ${rows.length} full games, ${seconds.toFixed(0)} seconds.
Net worth is in day-one dollars.

## Targets

${table(['Target', 'Goal', 'Result', ''], targets)}

## By city

${table(['Bot', 'City', 'Worst 10%', 'Median', 'Best 10%', 'Stable or better', 'Rich', 'Collapsed', 'Ever evicted'], perCity)}

The gap between the easiest and hardest city for the sensible player is ${pct(Math.max(...byCity) - Math.min(...byCity))}.

## Endings

${table(['Ending', ...BOT_IDS], endings)}

## Does one strategy dominate?

Sensible runs that finished, by the job held at the end:

${table(
  ['Track', 'Runs', 'Median', 'Stable or better', 'Rich'],
  strategy((r) => r.track),
)}

By business owned at the end:

${table(
  ['Business', 'Runs', 'Median', 'Stable or better', 'Rich'],
  strategy((r) => r.business ?? 'none'),
)}

## What went wrong

The last serious setback in sensible and greedy runs that ended below Stable:

${table(['Setback', 'Runs', 'Share'], causes)}

## Pacing (sensible)

- First lease: day ${quantile(housed, 0.5)} at the median. ${pct(1 - housed.length / sensible.length)} never got one.
- Days in Day mode: ${quantile(
    sensible.map((r) => r.dayModeDays),
    0.5,
  ).toFixed(0)} at the median. Week mode: ${quantile(
    sensible.map((r) => r.weekModeDays),
    0.5,
  ).toFixed(0)}.
- Events per run: ${quantile(
    sensible.map((r) => r.events),
    0.5,
  )} at the median, ${quantile(
    sensible.map((r) => r.distinctEvents),
    0.5,
  )} of them different.
`;
}

const started = performance.now();
const rows = await play();
const text = report(rows, (performance.now() - started) / 1000);
console.log(text);
if (official) {
  writeFileSync(new URL('../docs/BALANCE.md', import.meta.url), text);
  console.log('Saved to docs/BALANCE.md');
}
