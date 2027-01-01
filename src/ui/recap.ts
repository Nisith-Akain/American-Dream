/** The big moments: getting paid, losing a shift, and how the day went. */
import type { GameData } from '../data/schemas/index.ts';
import { dayOf, timeLabel, HOURS_PER_DAY } from '../sim/core/clock.ts';
import { formatMoney } from '../sim/core/prices.ts';
import { liquid, monthlyExpenses } from '../sim/core/status.ts';
import { NEED_IDS, type GameState, type LedgerEntry, type NeedId } from '../sim/core/types.ts';
import { h } from './dom.ts';
import { MILESTONES } from '../sim/life/milestones.ts';
import { nextRung } from './wealth.ts';
import { deadlines } from './goals.ts';
import { NEED_NAMES } from './parts.ts';

/** Runs a number from one value to another. Returns how to stop it where it is. */
export function countTo(
  from: number,
  to: number,
  show: (value: number) => void,
  still: boolean,
  ms = 1100,
): () => void {
  let frame = 0;
  const started = performance.now();
  const step = (now: number): void => {
    const part = Math.min(1, (now - started) / ms);
    // Quick at first, slow at the end, so that the last digits can be read.
    show(Math.round(from + (to - from) * (1 - (1 - part) ** 3)));
    if (part < 1) frame = requestAnimationFrame(step);
  };
  if (still || from === to) show(to);
  else frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

/** What a sum means in this life, which says more than the sum. */
export function worthOf(state: GameState, data: GameData, amount: number): string {
  const { rent, periodDays } = state.player.housing;
  if (rent > 0 && periodDays >= 28) {
    const share = Math.round((amount / rent) * 100);
    return share >= 100 ? 'That is the whole rent.' : `That is ${share}% of the rent.`;
  }
  const days = amount / (monthlyExpenses(state, data) / 30);
  return days >= 1.5
    ? `Enough to live on for about ${Math.round(days)} days.`
    : days >= 0.5
      ? 'Enough to live on for about a day.'
      : 'A start.';
}

export interface Banner {
  tone: 'good' | 'bad';
  /** Cents, counted up. Null for bad news. */
  amount: number | null;
  title: string;
  text: string;
}
/** Work that has just been paid. */
export function paydayOf(
  state: GameState,
  data: GameData,
  fresh: readonly LedgerEntry[],
): Banner | null {
  const paid = fresh.filter(
    ({ amount, reason }) =>
      amount > 0 && (/paycheck/i.test(reason) || data.gigs.some((gig) => gig.title === reason)),
  );
  if (paid.length === 0) return null;
  const amount = paid.reduce((sum, entry) => sum + entry.amount, 0);
  const before = state.finance.ledger.slice(0, -fresh.length);
  const best = before.reduce((most, entry) => Math.max(most, entry.amount), 0);
  const title =
    best === 0 ? 'Your first money' : amount > best ? 'Your best pay yet' : paid.at(-1)!.reason;
  return {
    tone: 'good',
    amount,
    title: title.replace(/ \(.*\)$/, ''),
    text: worthOf(state, data, amount),
  };
}
const LOSSES: [RegExp, string][] = [
  [/^You missed a shift/, 'Missed shift'],
  [/^Fired/, 'You lost your job'],
  [/^Layoff notice/, 'Your job is going'],
  [/^Laid off/, 'Your last day'],
  [/^No spot for you/, 'The work is gone for today'],
];
/** Losing a shift or a job is not a small note in the corner. */
export function lossOf(text: string): Banner | null {
  const title = LOSSES.find(([words]) => words.test(text))?.[1];
  return title === undefined ? null : { tone: 'bad', amount: null, title, text };
}

/** A large note over the street that goes away by itself. */
export function banner({ tone, amount, title, text }: Banner, still: boolean): HTMLElement {
  const sum = h('strong', { class: 'banner-sum' });
  if (amount !== null) {
    countTo(0, amount, (value) => (sum.textContent = `+${formatMoney(value)}`), still, 1300);
  }
  return h(
    'div',
    { class: `banner ${tone}` },
    amount !== null && sum,
    h('strong', { class: 'banner-title' }, title),
    h('span', null, text),
  );
}

export interface Day {
  /** Hour the day began, and what the player had then. */
  since: number;
  money: number;
  /** The lowest each need has been since, and when. */
  lows: Partial<Record<NeedId, { value: number; hour: number }>>;
  /** How far each character trusted the player when the day began. */
  trust?: Record<string, number>;
}
export const newDay = (state: Readonly<GameState>): Day => ({
  since: state.hour,
  money: liquid(state as GameState),
  lows: {},
  trust: Object.fromEntries(Object.entries(state.npcs).map(([id, npc]) => [id, npc.trust])),
});
/** A saved run is opened in the middle of a day: that day began at midnight. */
export function openedDay(state: Readonly<GameState>): Day {
  const since = dayOf(state.hour) * HOURS_PER_DAY;
  const change = state.finance.ledger
    .filter((entry) => entry.hour >= since)
    .reduce((sum, entry) => sum + entry.amount, 0);
  return { since, money: liquid(state as GameState) - change, lows: {} };
}
export function watch(day: Day, { player, hour }: Readonly<GameState>): void {
  for (const need of NEED_IDS) {
    const value = player.needs[need];
    if (value < (day.lows[need]?.value ?? 101)) day.lows[need] = { value, hour };
  }
}

const grouped = (entries: readonly LedgerEntry[]): [string, number][] => {
  const sums = new Map<string, number>();
  for (const { reason, amount } of entries) {
    const name = reason.replace(/ \(.*\)$/, '');
    sums.set(name, (sums.get(name) ?? 0) + amount);
  }
  return [...sums].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
};
const RISK: Record<NeedId, string> = {
  food: 'Below 20, hunger starts to cost you health.',
  sleep: 'Go too long without sleep and you collapse.',
  health: 'At 0 you wake up in the hospital, with the bill.',
  hygiene: 'Managers notice, and so do strangers.',
  calm: 'When it runs out, everything is harder.',
};

export interface Recap {
  earned: number;
  spent: number;
  top: [string, number][];
  close: string[];
  due: string[];
  /** Every seventh day: what the week brought in, against what a week costs. */
  week: { earned: number; costs: number } | null;
}
export function recapOf(state: GameState, data: GameData, day: Day): Recap {
  const entries = state.finance.ledger.filter((entry) => entry.hour >= day.since);
  const sum = (test: (amount: number) => boolean): number =>
    entries.reduce((total, { amount }) => total + (test(amount) ? amount : 0), 0);
  const lows = NEED_IDS.flatMap((need) => {
    const low = day.lows[need];
    return low && low.value < 25 ? [{ need, ...low }] : [];
  }).sort((a, b) => a.value - b.value);
  const trouble = state.events.notices
    .filter((note) => note.tone === 'bad' && note.hour >= day.since)
    .map((note) => note.text);
  const close = [
    ...lows
      .slice(0, 2)
      .map(
        ({ need, value, hour }) =>
          `${NEED_NAMES[need]} fell to ${Math.round(value)} at ${timeLabel(hour)}. ${RISK[need]}`,
      ),
    ...new Set(trouble.slice(-3)),
  ].slice(0, 3);
  const due = deadlines(state, data)
    .filter((one) => one.hour - state.hour <= 30)
    .slice(0, 4)
    .map((one) => {
      const later = dayOf(one.hour) > dayOf(state.hour);
      return `${one.text}, ${later ? 'tomorrow' : 'today'} at ${timeLabel(one.hour)}`;
    });
  return {
    earned: sum((amount) => amount > 0),
    spent: -sum((amount) => amount < 0),
    top: grouped(entries).slice(0, 4),
    close,
    due,
    week:
      dayNumber(day.since) % 7 === 0
        ? {
            earned: state.finance.incomeByDay.slice(-7).reduce((total, one) => total + one, 0),
            costs: Math.round((monthlyExpenses(state, data) * 7) / 30),
          }
        : null,
  };
}

/** The day in one sentence: the money, the rent, and somebody. */
export function payoff(state: GameState, data: GameData, day: Day, earned: number): string {
  const { rent, periodDays } = state.player.housing;
  const have = liquid(state);
  const parts = [earned > 0 ? `you earned ${formatMoney(earned)}` : 'you got through it'];
  if (periodDays > 0 && rent > 0) {
    parts.push(
      have >= rent
        ? 'the next rent is covered'
        : `you are ${formatMoney(rent - have)} away from the rent`,
    );
  } else if (have > day.money) parts.push('you end it with more than you started');
  const closer = data.npcs
    .map((def) => ({
      name: def.name.split(' ')[0]!,
      up: state.npcs[def.id]!.trust - (day.trust?.[def.id] ?? state.npcs[def.id]!.trust),
    }))
    .sort((a, b) => b.up - a.up)[0];
  if (closer && closer.up >= 1) parts.push(`${closer.name} will remember your name`);
  const last = parts.length > 1 ? ` and ${parts.pop()!}` : '';
  return `Today ${parts.join(', ')}${last}.`;
}
/** The one thing that is closest to being reached. */
export function almost(state: GameState, data: GameData): string | null {
  const reached = state.events.milestones ?? [];
  const next = MILESTONES.filter((def) => !reached.some((m) => m.id === def.id))
    .map((def) => ({ def, progress: def.progress(state) }))
    .sort((a, b) => b.progress[0] / b.progress[1] - a.progress[0] / a.progress[1])[0];
  const rung = nextRung(state, data);
  if (next && next.progress[0] > 0) {
    const [have, need] = next.progress;
    return `Nearly there: ${next.def.title}, ${have.toLocaleString('en-US')} of ${need.toLocaleString('en-US')}.`;
  }
  return rung && `Next step up: ${rung.title.toLowerCase()}. ${rung.opens}`;
}

export function recapScreen(
  state: GameState,
  data: GameData,
  day: Day,
  still: boolean,
): HTMLElement {
  const { earned, spent, top, close, due, week } = recapOf(state, data, day);
  const now = liquid(state);
  const near = almost(state, data);
  const change = now - day.money;
  const sum = h('strong', { class: 'recap-sum' });
  countTo(0, earned, (value) => (sum.textContent = formatMoney(value)), still, 1300);
  const list = (title: string, rows: (string | HTMLElement)[], none: string): HTMLElement =>
    h(
      'section',
      null,
      h('h3', null, title),
      rows.length > 0
        ? h('ul', { class: 'recap-list' }, ...rows.map((row) => h('li', null, row)))
        : h('p', null, none),
    );
  return h(
    'div',
    { class: 'recap' },
    h('p', { class: 'recap-payoff' }, payoff(state, data, day, earned)),
    h(
      'p',
      { class: 'recap-top' },
      sum,
      h('span', null, `earned${spent > 0 ? `, ${formatMoney(spent)} spent` : ''}`),
    ),
    h(
      'p',
      null,
      `You have ${formatMoney(now)}${change === 0 ? '' : `, ${formatMoney(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than when the day began`}.`,
    ),
    top.length > 0 &&
      h(
        'ul',
        { class: 'recap-list money' },
        ...top.map(([reason, amount]) =>
          h(
            'li',
            null,
            h('span', null, reason),
            h('span', null, `${amount > 0 ? '+' : ''}${formatMoney(amount)}`),
          ),
        ),
      ),
    week &&
      h(
        'section',
        null,
        h('h3', null, 'This week'),
        h(
          'p',
          null,
          `You earned ${formatMoney(week.earned)}. A week of rent, food and basics costs about ${formatMoney(week.costs)}. ${
            week.earned >= week.costs
              ? `That leaves ${formatMoney(week.earned - week.costs)} to save.`
              : `You are ${formatMoney(week.costs - week.earned)} short.`
          }`,
        ),
      ),
    near !== null && h('p', { class: 'recap-next' }, near),
    list('What nearly went wrong', close, 'Nothing. A quiet day is worth something, too.'),
    list('Coming up', due, 'Nothing is due in the next day.'),
  );
}
/** Counted from 1, as the player does. */
export const dayNumber = (hour: number): number => Math.floor(hour / HOURS_PER_DAY) + 1;
