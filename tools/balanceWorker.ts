import { parentPort, workerData } from 'node:worker_threads';
import { DAYS_PER_YEAR, dayOf } from '../src/sim/core/clock.ts';
import type { EndingId } from '../src/sim/core/types.ts';
import { playBot, type BotId } from './bots.ts';
import { loadGameDataFromDisk } from './loadData.ts';

export interface Job {
  bot: BotId;
  city: string;
  from: number;
  to: number;
}
export interface Row {
  bot: BotId;
  city: string;
  seed: string;
  ending: EndingId;
  netWorth: number; // day-one dollars
  days: number;
  housing: string;
  job: string;
  track: string;
  business: string | null;
  collapses: number;
  evicted: boolean;
  phase: string;
  events: number;
  dayModeDays: number;
  weekModeDays: number;
  firstHome: number | null;
  distinctEvents: number;
  lastCause: string;
}

const data = loadGameDataFromDisk();
const { jobs, prefix } = workerData as { jobs: Job[]; prefix: string };
for (const { bot, city, from, to } of jobs) {
  const rows: Row[] = [];
  for (let i = from; i < to; i++) {
    const seed = `${prefix}-${i}`;
    const run = playBot(data, bot, city, seed);
    const { state } = run;
    const bad = state.events.moments.filter((m) =>
      /Collapsed|Lost the|Evicted|Locked out|went under|Robbed|left\./.test(m.text),
    );
    const home = state.events.moments.find((m) => /Got the keys|Moved into/.test(m.text));
    rows.push({
      bot,
      city,
      seed,
      ending: state.ending!.id,
      netWorth: state.ending!.netWorth / 100 / state.economy.priceIndex,
      days: Math.min(dayOf(state.hour), 5 * DAYS_PER_YEAR),
      housing: state.player.housing.id,
      job: state.player.job?.id ?? 'none',
      track: data.jobs.find((j) => j.id === state.player.job?.id)?.track ?? 'none',
      business: state.player.business?.kind ?? null,
      collapses: state.player.collapses.length,
      evicted: state.events.moments.some((m) => m.text.startsWith('Evicted')),
      phase: state.economy.phase,
      events: run.events,
      dayModeDays: run.modeDays.day,
      weekModeDays: run.modeDays.week,
      firstHome: home ? dayOf(home.hour) : null,
      distinctEvents: Object.keys(state.events.history).length,
      lastCause:
        bad
          .at(-1)
          ?.text.replace(/\$[\d,.]+/g, '$')
          .replace(/ the .* job\./, ' a job.') ?? '',
    });
  }
  parentPort!.postMessage(rows);
}
