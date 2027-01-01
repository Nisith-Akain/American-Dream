/**
 * One world, several clocks. Time only passes for a player when they do something, so one can get
 * ahead of the others. To keep everybody within the same day or so, nobody starts a new day while
 * somebody close behind is still a day back.
 */
import type { Player } from './protocol.ts';

/** Someone further back than this has only just arrived, and lives through the days on their own. */
export const FAR_BEHIND = 3;

/** Who has to catch up before a player on `day` may begin the next one. */
export const waitingFor = (day: number, others: readonly Player[]): Player[] =>
  others.filter(({ life }) => {
    if (!life || life.away) return false;
    const behind = day - life.day;
    return behind >= 1 && behind <= FAR_BEHIND;
  });
