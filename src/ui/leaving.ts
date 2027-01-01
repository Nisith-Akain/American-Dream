/** Walking away from a job or a home: where to do it, and what it costs before it is done. */
import type { GameData } from '../data/schemas/index.ts';
import { housingName } from '../sim/core/context.ts';
import { formatMoney } from '../sim/core/prices.ts';
import { housingRank } from '../sim/core/status.ts';
import type { Action, GameState } from '../sim/core/types.ts';
import { heldJobs } from '../sim/work/jobs.ts';
import { h } from './dom.ts';
import { capital, when } from './parts.ts';

export interface Leaving {
  title: string;
  /** What happens, one sentence each. */
  lines: string[];
  yes: string;
  no: string;
}
export const isLeaving = (action: Action): boolean =>
  action.type === 'quit_job' || action.type === 'move_out';

/** What the player is told before they decide. Null when there is nothing to leave. */
export function leaving(
  state: Readonly<GameState>,
  data: GameData,
  action: Action,
): Leaving | null {
  if (action.type === 'quit_job') return quitting(state, data, action.job);
  if (action.type === 'move_out' && housingRank(state.player.housing.id) >= 2)
    return state.player.housing.id === 'owned' ? selling(state) : movingOut(state);
  return null;
}

function quitting({ player }: Readonly<GameState>, data: GameData, id?: string): Leaving | null {
  const held = heldJobs(player);
  const job = held.find((one) => !id || one.id === id);
  const def = data.jobs.find((one) => one.id === job?.id);
  if (!job || !def) return null;
  const week = job.hourlyWage * def.hours * def.days.length;
  const { housing } = player;
  return {
    title: `Quit as ${def.title}?`,
    lines: [
      `You lose about ${formatMoney(week)} a week before tax.`,
      job.unpaidGross > 0 && 'The hours you have already worked are paid out now.',
      held.length > 1
        ? 'You keep your other work.'
        : housing.rent > 0 &&
          `You will have no job, and ${formatMoney(housing.rent)} for your home is still due ${when(housing.nextDueHour)}.`,
    ].filter((line) => line !== false),
    yes: 'Quit the job',
    no: 'Keep the job',
  };
}

function movingOut({ player }: Readonly<GameState>): Leaving {
  const { housing } = player;
  const back = housing.deposit - housing.owed;
  return {
    title: `Leave ${housingName(housing.id)}?`,
    lines: [
      housing.rent > 0 &&
        `You stop paying ${formatMoney(housing.rent)} every ${housing.periodDays} days. What is already paid is not returned.`,
      back > 0 && `You get ${formatMoney(back)} of your deposit back.`,
      back < 0 &&
        `You still owe ${formatMoney(-back)} in rent. It becomes a bill, and your credit drops.`,
      'You have to be out right away. Without another place, tonight is the shelter or the street.',
      'Found somewhere else? Rent or buy that first, and this one ends without a night outside.',
    ].filter((line) => line !== false),
    yes: 'Move out',
    no: 'Stay',
  };
}

/** What selling brings in. The same sum as `move_out` in the rules, where six percent is lost. */
export function saleOf({ player, finance }: Readonly<GameState>): {
  price: number;
  mortgage: number;
  left: number;
} {
  const price = Math.round(player.housing.homeValue * 0.94);
  const mortgage = finance.debts.find((debt) => debt.kind === 'mortgage')?.balance ?? 0;
  return { price, mortgage, left: price - mortgage };
}

function selling(state: Readonly<GameState>): Leaving {
  const { housing } = state.player;
  const { price, mortgage, left } = saleOf(state);
  const loan = state.finance.debts.find((debt) => debt.kind === 'mortgage');
  return {
    title: 'Sell your home?',
    lines: [
      `It sells for ${formatMoney(price)}, after 6% in costs.`,
      mortgage > 0 && `${formatMoney(mortgage)} of that goes to the bank to end the mortgage.`,
      left >= 0
        ? `You keep ${formatMoney(left)}.`
        : `That is ${formatMoney(-left)} too little. The rest becomes a bill you still owe.`,
      `You stop paying ${loan ? `${formatMoney(loan.minPayment)} a month to the bank and ` : ''}${formatMoney(housing.rent)} a month in upkeep.`,
      'You have to be out right away. Without another place, tonight is the shelter or the street.',
    ].filter((line) => line !== false),
    yes: 'Sell the home',
    no: 'Keep the home',
  };
}

/** Opens the question. Greyed out while the player is in the middle of something. */
export function leaveButton(
  state: Readonly<GameState>,
  action: Action,
  label: string,
  what: string,
  act: (action: Action) => void,
): HTMLElement {
  const busy = state.player.activity !== null;
  return h(
    'button',
    {
      type: 'button',
      class: 'plain leave',
      'data-key': `leave-${action.type}-${what}`,
      'aria-label': `${label}: ${what}`,
      'aria-disabled': busy ? 'true' : undefined,
      title: busy ? 'Finish what you are doing first' : undefined,
      onClick: () => {
        if (!busy) act(action);
      },
    },
    label,
  );
}

export const leaveHomeLabel = ({ player }: Readonly<GameState>): string =>
  player.housing.id === 'owned' ? 'Sell the home' : 'Move out';

/** The home and every job, each with the way out of it. Null without either. */
export function homeAndWork(
  state: Readonly<GameState>,
  data: GameData,
  act: (action: Action) => void,
): HTMLElement | null {
  const { player } = state;
  const { housing } = player;
  const housed = housingRank(housing.id) >= 2;
  const jobs = heldJobs(player);
  if (!housed && jobs.length === 0) return null;
  const line = (name: string, note: string, button: HTMLElement): HTMLElement =>
    h('li', null, h('div', null, h('strong', null, name), h('small', null, note)), button);
  return h(
    'section',
    null,
    h('h3', null, 'Home and work'),
    h(
      'ul',
      { class: 'leave-list' },
      housed &&
        line(
          capital(housingName(housing.id)),
          housing.rent > 0
            ? `${formatMoney(housing.rent)} every ${housing.periodDays} days, next ${when(housing.nextDueHour)}`
            : 'You pay nothing here',
          leaveButton(state, { type: 'move_out' }, leaveHomeLabel(state), 'your home', act),
        ),
      ...jobs.map((job) => {
        const def = data.jobs.find((one) => one.id === job.id)!;
        return line(
          def.title,
          `${def.employer}, ${formatMoney(job.hourlyWage)} an hour before tax`,
          leaveButton(state, { type: 'quit_job', job: job.id }, 'Quit', def.title, act),
        );
      }),
    ),
  );
}
