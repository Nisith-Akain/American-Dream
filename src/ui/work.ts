/** The work button over the map: go to your shift, wait for it, or find work to do. */
import type { GameData } from '../data/schemas/index.ts';
import { placeName } from '../game/map.ts';
import { h } from './dom.ts';
import { leaveButton } from './leaving.ts';
import { dayOf, hourOfDay, weekdayName, weekdayOf } from '../sim/core/clock.ts';
import { canStop } from '../sim/core/engine.ts';
import { formatMoney } from '../sim/core/prices.ts';
import type { Action, ActionOption, GameState } from '../sim/core/types.ts';
import { heldJobs, shiftStart } from '../sim/work/jobs.ts';

export interface WorkButton {
  label: string;
  note: string;
  /** What pressing it does. Null when there is nothing to do yet. */
  press: { work: string } | 'choose' | 'find' | 'stop' | { wait: number } | null;
}

const clock = (hour: number): string => `${hour % 12 || 12} ${hour % 24 < 12 ? 'am' : 'pm'}`;

/** Null when the button should not be shown at all. */
export function workButton(
  state: Readonly<GameState>,
  data: GameData,
  options: readonly ActionOption[],
): WorkButton | null {
  if (state.mode !== 'day') return null;
  const { activity } = state.player;
  if (activity) {
    if (!canStop(activity)) return null;
    return {
      label: activity.type === 'work' ? 'Stop working' : 'Stop',
      note: `${activity.label}, ${activity.hoursLeft} h left`,
      press: 'stop',
    };
  }
  const held = heldJobs(state.player).flatMap((job) => {
    const def = data.jobs.find((j) => j.id === job.id);
    return def ? [{ job, def, start: shiftStart(job, def) }] : [];
  });
  if (held.length === 0) return { label: 'Find work', note: 'You have no job yet', press: 'find' };

  const hour = hourOfDay(state.hour);
  const today = weekdayOf(state.hour);
  const where = ({ def }: (typeof held)[number]): string => `${def.title}, ${placeName(def.place)}`;
  if (held.length > 1 && options.some((o) => o.action.type === 'work' && o.enabled)) {
    return { label: 'Go to work', note: `You have ${held.length} jobs. Pick one`, press: 'choose' };
  }
  for (const option of options) {
    const { action } = option;
    if (action.type !== 'work' || !option.enabled) continue;
    const one = held.find(({ job }) => job.id === (action.job ?? state.player.job?.id))!;
    return { label: 'Go to work', note: where(one), press: { work: one.job.id } };
  }

  // Nothing to start right now: the soonest shift still ahead.
  const next = held
    .map((one) => {
      let ahead = 0;
      const done = one.job.lastShiftDay === dayOf(state.hour) || hour >= one.start;
      if (done) ahead = 1;
      while (ahead < 7 && !one.def.days.includes((today + ahead) % 7)) ahead++;
      return { one, ahead, away: ahead * 24 + one.start - hour };
    })
    .sort((a, b) => a.away - b.away)[0]!;
  const { one, ahead, away } = next;
  if (ahead === 0) {
    return {
      label: 'Wait for your shift',
      note: `${where(one)}. Starts at ${clock(one.start)}`,
      press: { wait: away },
    };
  }
  const day = ahead === 1 ? 'tomorrow' : weekdayName(state.hour + ahead * 24);
  return { label: 'Go to work', note: `Next shift ${day} at ${clock(one.start)}`, press: null };
}

/** One button per job. A job that cannot be started now says why. */
export function workChoices(
  state: Readonly<GameState>,
  data: GameData,
  options: readonly ActionOption[],
  pick: (action: Action) => void,
): HTMLElement {
  return h(
    'div',
    { class: 'action-group' },
    ...heldJobs(state.player).flatMap((job) => {
      const def = data.jobs.find((j) => j.id === job.id)!;
      const option = options.find(
        ({ action }) => action.type === 'work' && (action.job ?? state.player.job?.id) === job.id,
      );
      const open = option?.enabled === true;
      const start = h(
        'button',
        {
          type: 'button',
          class: 'action',
          'aria-disabled': open ? undefined : 'true',
          onClick: () => {
            if (open) pick(option.action);
          },
        },
        h('span', { class: 'action-label' }, `${def.title}, ${placeName(def.place)}`),
        h(
          'span',
          { class: `action-note ${open ? '' : 'blocked'}` },
          open
            ? `${def.hours} hours at ${formatMoney(job.hourlyWage)} an hour`
            : (option?.blockedReason ?? 'No shift to start today'),
        ),
      );
      return [
        start,
        leaveButton(state, { type: 'quit_job', job: job.id }, 'Quit', def.title, pick),
      ];
    }),
  );
}
