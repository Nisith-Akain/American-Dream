/** Holding more than one job: which ones, and when each shift starts. */
import type { Job } from '../../data/schemas/index.ts';
import type { JobState, PlayerState } from '../core/types.ts';

export const MAX_JOBS = 3;
export const OVERTIME_PER_DAY = 8;
/** An evening shift can run to 2 am. */
const LATEST_END = 26;

/** The job last worked comes first; most of the game only looks at that one. */
export const heldJobs = (player: Readonly<PlayerState>): JobState[] =>
  player.job ? [player.job, ...player.otherJobs] : [];

export const shiftStart = (job: Readonly<JobState>, def: Job): number =>
  job.shiftStart ?? def.startHour;

export interface Shift {
  days: readonly number[];
  start: number;
  hours: number;
}

/**
 * The hour a new job can start so that no shift overlaps another: its usual hour if that is free,
 * otherwise the free hour closest to it. Null when the day is already full.
 */
export function fitShift(taken: readonly Shift[], job: Job): number | null {
  const clashes = (start: number): boolean =>
    taken.some(
      (shift) =>
        shift.days.some((day) => job.days.includes(day)) &&
        start < shift.start + shift.hours &&
        shift.start < start + job.hours,
    );
  for (let away = 0; away < 24; away++) {
    for (const start of [job.startHour + away, job.startHour - away]) {
      if (start >= 5 && start + job.hours <= LATEST_END && !clashes(start)) return start;
    }
  }
  return null;
}

/**
 * What one extra hour is worth, as a multiple of the hourly wage. Federal law pays time and a half
 * past 40 hours a week. California also pays it past 8 hours in a day, and double past 12.
 */
export function hourRate(cityId: string, dayHour: number, weekHour: number): number {
  if (cityId === 'san-francisco') {
    if (dayHour > 12) return 2;
    if (dayHour > 8) return 1.5;
  }
  return weekHour > 40 ? 1.5 : 1;
}
