import { DAYS_PER_YEAR, RUN_HOURS, dayOf } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import { formatMoney, netWorth, totalDebt } from '../core/prices.ts';
import { friendCount, housingRank, partnerOf } from '../core/status.ts';
import type { EndingId, EndingResult, GameState } from '../core/types.ts';

export const ENDINGS: Record<EndingId, { title: string; text: string }> = {
  rich: {
    title: 'Rich',
    text: 'You made it, and there are people to tell. Statistically, you are a rounding error.',
  },
  rich_alone: {
    title: 'Rich and Alone',
    text: 'The number is very large. The table is set for one.',
  },
  comfortable: {
    title: 'Comfortable',
    text: 'The car noise is just noise. You bought the good olive oil and did not check the price.',
  },
  stable: {
    title: 'Stable',
    text: 'Rent is paid, there is money left, and nothing is on fire. It took everything you had.',
  },
  paycheck: {
    title: 'Paycheck to Paycheck',
    text: 'You have a job, a door, and eleven days until the rent. You have done this math before.',
  },
  broke_loved: {
    title: 'Broke but Loved',
    text: 'The account is empty. The phone keeps ringing, and it is all people who mean it.',
  },
  back_to_start: {
    title: 'Back Where You Started',
    text: 'Five years. Same bench. It has a new armrest in the middle.',
  },
  collapsed: {
    title: 'Collapsed',
    text: 'Your body kept its own ledger, and it called in the debt twice in one month.',
  },
  killed: {
    title: 'Killed',
    text: 'It took less than a minute. The city had a form for it, and the form had your name on it.',
  },
  prison: {
    title: 'In Prison',
    text: 'The five years end while you are inside. Everything you built was built for someone who was free.',
  },
  walked_away: {
    title: 'Walked Away',
    text: 'You stopped before the city could decide. That is also an answer.',
  },
};

/** Playing on after the five years, for as long as the player likes. */
export const isEndless = (state: Readonly<GameState>): boolean =>
  (state.events.flags['endless'] ?? 0) > 0;
/** Whether a run that has ended could go on: five years lived, and still alive and free. */
export const canPlayOn = ({ ending }: Readonly<GameState>): boolean =>
  ending !== null &&
  ending.hour >= RUN_HOURS &&
  !['collapsed', 'killed', 'prison'].includes(ending.id);
export function playOn(state: GameState): void {
  if (!canPlayOn(state)) return;
  state.events.flags['endless'] = 1;
  state.ending = null;
}

function classify(state: GameState, ctx: Ctx): EndingId {
  const { endings } = ctx.data.balance;
  if ((state.events.flags['final_collapse'] ?? 0) > 0) return 'collapsed';
  if ((state.events.flags['killed'] ?? 0) > 0) return 'killed';
  if ((state.events.flags['prison'] ?? 0) > 0) return 'prison';
  if (state.hour >= RUN_HOURS && !isEndless(state) && (state.player.law.term?.left ?? 0) > 3)
    return 'prison';
  if (state.hour < RUN_HOURS && dayOf(state.hour) < 60) return 'walked_away';
  // Measured in day-one dollars, so inflation alone cannot make anyone rich.
  const worth = netWorth(state) / 100 / state.economy.priceIndex;
  const rank = housingRank(state.player.housing.id);
  const close = friendCount(state, endings.lovedAffection);
  const loved = close >= endings.lovedCount || partnerOf(state) !== null;
  if (worth >= endings.rich) return close === 0 ? 'rich_alone' : 'rich';
  // A rented room is a step, not a destination: both of these need a place of your own.
  if (worth >= endings.comfortable && rank >= 5) return 'comfortable';
  if (worth >= endings.stable && rank >= 5) return 'stable';
  // Money without a place of their own still counts, if there is twice as much of it.
  if (worth >= endings.stable * 2 && rank >= 4) return 'stable';
  if (loved && worth < endings.stable) return 'broke_loved';
  if (rank <= 2) return 'back_to_start';
  return 'paycheck';
}

/** Plain facts about why it went the way it did. */
function explain(state: GameState): string[] {
  const { finance, player } = state;
  const causes: string[] = [];
  const spent: Record<string, number> = {};
  let earned = 0;
  const count = (reason: string, amount: number): void => {
    const name = reason.replace(/ \(.*\)$/, '');
    if (/savings|index fund|shares|Deposit returned|deposit|loan/i.test(name)) return;
    if (amount < 0) spent[name] = (spent[name] ?? 0) - amount;
    else earned += amount;
  };
  for (const totals of Object.values(finance.ledgerArchive)) {
    for (const [reason, amount] of Object.entries(totals)) count(reason, amount);
  }
  for (const entry of finance.ledger) count(entry.reason, entry.amount);
  if ((state.events.flags['final_collapse'] ?? 0) > 0) {
    const drains: Record<string, number> = {};
    for (const day of [state.reasons.today, state.reasons.yesterday]) {
      for (const [reason, amount] of Object.entries(day.health)) {
        if (amount < 0) drains[reason] = (drains[reason] ?? 0) - amount;
      }
    }
    const worst = Object.entries(drains).sort((a, b) => b[1] - a[1]);
    if (worst[0])
      causes.push(
        `What ran your health down at the end: ${worst
          .map(([r]) => r.toLowerCase())
          .slice(0, 2)
          .join(', ')}.`,
      );
    causes.push('Two collapses within 30 days ends a run.');
  }
  const top = Object.entries(spent)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2);
  const evictions = state.events.flags['evictions'] ?? 0;
  if (evictions > 0) {
    causes.push(
      `The rent got ahead of you, and you were evicted${evictions > 1 ? ` ${evictions} times` : ''}.`,
    );
  }
  if (earned > 0) causes.push(`You brought home ${formatMoney(earned)} in all.`);
  if (top.length > 0) {
    causes.push(
      `Most of it went to ${top.map(([r, a]) => `${r.toLowerCase().replace(/^bought /, '')} (${formatMoney(a)})`).join(' and ')}.`,
    );
  }
  const debt = totalDebt(state);
  if (debt > 0) causes.push(`You still owe ${formatMoney(debt)}.`);
  if (player.law.record !== 'none' && causes.length < 4) {
    causes.push(
      `A ${player.law.record} conviction, and ${player.law.jailDays} days in jail. It counts against every job application.`,
    );
  }
  if (player.collapses.length > 0 && causes.length < 4) {
    causes.push(
      `You were hospitalized ${player.collapses.length === 1 ? 'once' : `${player.collapses.length} times`}.`,
    );
  }
  const friends = friendCount(state, 60);
  causes.push(
    friends === 0
      ? 'Nobody you met would call you a close friend.'
      : `${friends} ${friends === 1 ? 'person' : 'people'} would pick up if you called.`,
  );
  return causes.slice(0, 5);
}

export function endRun(state: GameState, ctx: Ctx): void {
  if (state.ending) return;
  const id = classify(state, ctx);
  const plain =
    id === 'walked_away'
      ? 'Left while it was still a choice.'
      : 'Kept going, one day after another.';
  let best = { text: plain, weight: -1 };
  for (const moment of state.events.moments) if (moment.weight >= best.weight) best = moment;
  const worth = netWorth(state);
  state.finance.netWorthHistory.push({ day: dayOf(state.hour), value: worth });
  state.events.pending = null;
  const result: EndingResult = {
    id,
    ...ENDINGS[id],
    hour: state.hour,
    netWorth: worth,
    definingMoment: best.text,
    causes: explain(state),
  };
  if (id === 'back_to_start' && dayOf(state.hour) < 5 * DAYS_PER_YEAR) {
    result.text = 'You are outside again. The bench has a new armrest in the middle.';
  }
  state.ending = result;
}
