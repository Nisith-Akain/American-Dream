/** The next hour of the day worth waiting for where the player is. */
import type { Ctx } from './context.ts';
import { dayOf, hourOfDay, weekdayOf } from './clock.ts';
import { heldJobs, shiftStart } from '../work/jobs.ts';
import type { GameState, PlaceId } from './types.ts';

/** The longest one press waits, and so how far ahead a moment is looked for. */
export const LONGEST_WAIT = 12;

/** When the counter opens at places that keep hours. */
const OPENS: Partial<Record<PlaceId, number>> = {
  county: 8,
  clinic: 8,
  library: 9,
  bank: 9,
  apartments: 9,
};

export interface Moment {
  /** Hours from now. */
  away: number;
  hour: number;
  why: string;
}

/** Null when nothing is coming that "wait an hour" would not reach just as well. */
export function nextMoment(state: GameState, ctx: Ctx): Moment | null {
  const { player } = state;
  const found: Moment[] = [];
  const at = (hourOfTheDay: number, why: string, open: (hour: number) => boolean): void => {
    let away = (hourOfTheDay - hourOfDay(state.hour) + 24) % 24;
    if (away === 0) away = 24;
    if (away >= 2 && away <= LONGEST_WAIT && open(state.hour + away)) {
      found.push({ away, hour: hourOfTheDay % 24, why });
    }
  };
  const always = (): boolean => true;
  for (const job of heldJobs(player)) {
    const def = ctx.data.jobs.find((j) => j.id === job.id);
    if (!def) continue;
    at(
      shiftStart(job, def),
      'Your shift starts then.',
      (hour) => def.days.includes(weekdayOf(hour)) && job.lastShiftDay !== dayOf(hour),
    );
  }
  for (const gig of ctx.data.gigs) {
    if (gig.place !== player.place) continue;
    at(
      gig.from,
      `${gig.title} can be started then.`,
      (hour) => gig.weekends || weekdayOf(hour) < 5,
    );
  }
  if (player.place === 'shelter') {
    at(6, 'Breakfast is served then.', always);
    at(ctx.data.balance.housing.shelterFirstHour, 'Check-in and supper open then.', always);
  }
  const opens = player.place === null ? undefined : OPENS[player.place];
  if (opens !== undefined) at(opens, 'They open then.', always);
  if (ctx.data.jobs.some((job) => job.place === player.place)) {
    at(7, 'The manager is in then.', always);
  }
  return found.sort((a, b) => a.away - b.away)[0] ?? null;
}
