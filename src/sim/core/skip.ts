/** Letting the hours run to the next shift, or to morning, without starving on the way there. */
import { stepTowards } from '../checks.ts';
import { heldJobs, shiftStart } from '../work/jobs.ts';
import { dayOf, HOURS_PER_DAY, hourOfDay, weekdayName, weekdayOf } from './clock.ts';
import type { Ctx } from './context.ts';
import { allow, block, type Check } from './options.ts';
import { housingRank } from './status.ts';
import type { Action, GameState } from './types.ts';

type SkipTo = 'shift' | 'morning';
/** Up, washed and on the bus. */
const MORNING = 7;

/** The hour the next shift starts, or null without a job. */
export function nextShift(state: Readonly<GameState>, ctx: Ctx): number | null {
  let soonest: number | null = null;
  for (const job of heldJobs(state.player)) {
    const def = ctx.data.jobs.find((one) => one.id === job.id);
    if (!def) continue;
    for (let day = 0; day < 8; day++) {
      const start = (dayOf(state.hour) + day) * HOURS_PER_DAY + shiftStart(job, def);
      if (start < state.hour || !def.days.includes(weekdayOf(start))) continue;
      if (job.lastShiftDay === dayOf(start)) continue;
      if (soonest === null || start < soonest) soonest = start;
      break;
    }
  }
  return soonest;
}

/** Null when it makes no sense to offer it. */
export function skipCheck(state: GameState, ctx: Ctx, to: SkipTo): Check | null {
  const { player } = state;
  let hours: number;
  if (to === 'shift') {
    const start = nextShift(state, ctx);
    if (start === null) return null;
    hours = start - state.hour;
  } else {
    const hour = hourOfDay(state.hour);
    if (hour >= MORNING && hour < 17) return null;
    hours = (MORNING - hour + 24) % 24;
  }
  if (hours < 1) return null;
  if (housingRank(player.housing.id) < 2 && !player.hasShelterBed && hours > 6) {
    return to === 'shift' ? block('You need a bed to skip a night', hours) : null;
  }
  return allow(hours);
}

export function skipHint(state: GameState, ctx: Ctx, to: SkipTo): string {
  const start = to === 'shift' ? nextShift(state, ctx) : null;
  const when =
    start === null
      ? ''
      : `${dayOf(start) === dayOf(state.hour) ? 'Today' : weekdayName(start)} at ${hourOfDay(start) % 12 || 12} ${hourOfDay(start) < 12 ? 'am' : 'pm'}. `;
  return `${when}You eat, wash and sleep on the way. Stops if anything needs you.`;
}

/** The next step on the way there. Null lets an hour pass. */
export function planSkip(state: GameState, ctx: Ctx): Action | null {
  const { player } = state;
  const { skip, needs } = player;
  if (!skip) return null;
  const left = skip.until - state.hour;
  if (left <= 0) {
    player.skip = null;
    if (skip.to === 'morning') return null;
    for (const job of heldJobs(player)) {
      const work = stepTowards(state, ctx, null, { type: 'work', job: job.id });
      if (work) return work;
    }
    return null;
  }
  const hour = hourOfDay(state.hour);
  const night = hour >= 21 || hour < 6;
  if (needs.food < (night ? 25 : 55) && left >= 2) {
    const meal =
      stepTowards(state, ctx, null, { type: 'eat', meal: 'home' }) ??
      stepTowards(state, ctx, 'shelter', { type: 'eat', meal: 'free' }) ??
      stepTowards(state, ctx, 'diner', { type: 'eat', meal: 'cheap' });
    if (meal) return meal;
    if (needs.food < 15) {
      player.skip = null;
      ctx.notice('bad', 'You stopped. There is nothing to eat here, and you need to.');
      return null;
    }
  }
  if (needs.hygiene < 60 && left >= 2 && !night) {
    const wash =
      stepTowards(state, ctx, null, { type: 'wash', where: 'home' }) ??
      stepTowards(state, ctx, 'shelter', { type: 'wash', where: 'shelter' });
    if (wash) return wash;
  }
  if (night || needs.sleep < 30) {
    const bed = player.hasShelterBed ? 'shelter' : null;
    const sleep = stepTowards(state, ctx, bed, { type: 'sleep', where: 'home' });
    if (sleep) return sleep;
  }
  return null;
}
