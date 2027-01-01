/** The long view: the ladder from the bench to the top, where the money is heading, what is next. */
import type { GameData } from '../data/schemas/index.ts';
import { dayOf } from '../sim/core/clock.ts';
import { formatMoney, netWorth } from '../sim/core/prices.ts';
import {
  cushion,
  housingRank,
  liquid,
  monthlyEssentials,
  monthlyExpenses,
  monthlyIncome,
  provenIncome,
} from '../sim/core/status.ts';
import type { GameState } from '../sim/core/types.ts';
import { h } from './dom.ts';

export interface Rung {
  id: string;
  title: string;
  /** What life is like from there on. */
  opens: string;
  have: number;
  need: number;
  money: boolean;
}

/** From the bench to a million, in the order most lives go. */
export function ladder(state: Readonly<GameState>, data: GameData): Rung[] {
  const now = state as GameState;
  const { player } = state;
  const worth = Math.max(0, netWorth(now));
  const months = 6 * monthlyEssentials(now, data);
  const million = Math.round(1e8 * state.economy.priceIndex);
  const owns =
    player.business !== null || Object.keys(player.stores).length > 0 || worth >= million;
  const yes = (done: boolean): Pick<Rung, 'have' | 'need' | 'money'> => ({
    ...{ have: done ? 1 : 0, need: 1, money: false },
  });
  const sum = (have: number, need: number): Pick<Rung, 'have' | 'need' | 'money'> => ({
    ...{ have: Math.min(have, need), need, money: true },
  });
  return [
    {
      ...{ id: 'job', title: 'A steady job' },
      opens: 'Landlords and the bank start to listen.',
      ...yes(player.job !== null || owns),
    },
    {
      ...{ id: 'door', title: 'A door of your own' },
      opens: 'Your own floor to furnish, a stove, and a bed nobody can take.',
      ...yes(housingRank(player.housing.id) >= 4),
    },
    {
      ...{ id: 'months', title: 'Six months saved' },
      opens: 'A lost job is a bad month and not the end. Time can run month by month.',
      ...sum(Math.max(0, cushion(now)), Math.max(1, months)),
    },
    {
      ...{ id: 'business', title: 'A business of your own' },
      opens: 'Money that comes in while you are somewhere else.',
      ...yes(owns),
    },
    {
      ...{ id: 'hundred', title: '$100,000 to your name' },
      opens: 'Money starts to earn more than you do.',
      ...sum(worth, Math.round(1e7 * state.economy.priceIndex)),
    },
    {
      ...{ id: 'million', title: '$1,000,000' },
      opens: 'Whole streets with your name over the doors.',
      ...sum(worth, million),
    },
  ];
}
export const nextRung = (state: Readonly<GameState>, data: GameData): Rung | null =>
  ladder(state, data).find((rung) => rung.have < rung.need) ?? null;

const amount = ({ have, need, money }: Rung): string =>
  money ? `${formatMoney(have)} of ${formatMoney(need)}` : have >= need ? 'Done' : 'Not yet';

export function ladderSection(state: Readonly<GameState>, data: GameData): HTMLElement {
  const rungs = ladder(state, data);
  const next = rungs.find((rung) => rung.have < rung.need);
  return h(
    'section',
    { class: 'ladder' },
    h('h3', null, 'The way up'),
    h(
      'ol',
      null,
      ...rungs.map((rung) => {
        const done = rung.have >= rung.need;
        return h(
          'li',
          { class: done ? 'done' : rung === next ? 'now' : '' },
          h('strong', null, rung.title),
          h('span', null, amount(rung)),
          rung === next && h('small', null, rung.opens),
        );
      }),
    ),
  );
}

// ------------------------------------------------------------- where it goes

/** What is left of a month, as things are now. */
export const monthlyLeft = (state: Readonly<GameState>, data: GameData): number => {
  const now = state as GameState;
  const income = Math.max(monthlyIncome(now), provenIncome(now, data));
  return income - monthlyExpenses(now, data);
};

const SVG = 'http://www.w3.org/2000/svg';
const draw = (tag: string, attributes: Record<string, string | number>, text = ''): SVGElement => {
  const el = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  if (text) el.textContent = text;
  return el;
};
const short = (cents: number): string => {
  const dollars = Math.round(cents / 100);
  const size = Math.abs(dollars);
  const sign = dollars < 0 ? '-' : '';
  if (size >= 1e6) return `${sign}$${(size / 1e6).toFixed(1)}M`;
  return size >= 1000 ? `${sign}$${Math.round(size / 1000)}k` : `${sign}$${size}`;
};

/** Net worth so far as a line, and dashed from here to the end of the five years. */
export function worthChart(state: Readonly<GameState>, data: GameData): HTMLElement {
  const worth = netWorth(state as GameState);
  const today = dayOf(state.hour);
  const left = monthlyLeft(state, data);
  const last = Math.max(1825, today + 365);
  // Before the first pay there is nothing to go by, and a line down would only be discouraging.
  const guess = monthlyIncome(state as GameState) > 0 || state.player.job !== null;
  const at = (day: number): number => worth + (left * (day - today)) / 30.4;
  const past = [...state.finance.netWorthHistory, { day: today, value: worth }];
  const years = Array.from({ length: Math.ceil(last / 365) }, (_, i) => (i + 1) * 365)
    .filter((day) => guess && day > today)
    .map((day) => ({ day, value: at(day) }));
  const values = [...past, ...years].map(({ value }) => value);
  const [low, high] = [Math.min(0, ...values), Math.max(100_000, ...values)];
  const [W, H, L, R, T, B] = [560, 190, 52, 58, 14, 24];
  const x = (day: number): number => L + (day / last) * (W - L - R);
  const y = (value: number): number => T + (1 - (value - low) / (high - low)) * (H - T - B);
  const line = (points: { day: number; value: number }[]): string =>
    points.map((p) => `${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const svg = draw('svg', { viewBox: `0 0 ${W} ${H}`, class: 'worth-chart', role: 'img' });
  const end = years.at(-1);
  svg.setAttribute(
    'aria-label',
    `Net worth: ${formatMoney(worth)} now${end ? `, about ${short(end.value)} by the end of year ${end.day / 365} at this pace` : ''}`,
  );
  for (const value of [...new Set([low, 0, high])]) {
    svg.append(
      draw('line', { x1: L, x2: W - R, y1: y(value), y2: y(value), class: 'grid' }),
      draw('text', { x: L - 6, y: y(value) + 4, 'text-anchor': 'end' }, short(value)),
    );
  }
  for (let year = 1; year * 365 <= last; year++) {
    svg.append(
      draw('text', { x: x(year * 365), y: H - 6, 'text-anchor': 'middle' }, `Year ${year}`),
    );
  }
  svg.append(
    draw('polyline', { points: line([past.at(-1)!, ...years]), class: 'ahead' }),
    draw('polyline', { points: line(past), class: 'past' }),
    draw('circle', { cx: x(today), cy: y(worth), r: 4.5, class: 'dot' }),
  );
  if (end) {
    svg.append(
      draw('text', { x: x(end.day) + 6, y: y(end.value) + 4, class: 'strong' }, short(end.value)),
    );
  }
  const cross = draw('line', { y1: T, y2: H - B, x1: 0, x2: 0, class: 'cross' });
  cross.setAttribute('visibility', 'hidden');
  svg.append(cross);
  const readout = h('p', { class: 'panel-note' });
  const pace = formatMoney(Math.abs(Math.round(left / 100) * 100));
  const rest = !guess
    ? 'Once money comes in, this shows where it is heading.'
    : `Dashed: about ${pace} ${left >= 0 ? 'more' : 'less'} each month, as things are now, without any growth on investments.`;
  readout.textContent = rest;
  svg.addEventListener('pointermove', (event) => {
    const area = svg.getBoundingClientRect();
    const day = Math.round(
      (((event.clientX - area.left) / area.width) * W - L) / ((W - L - R) / last),
    );
    if (day < 0 || day > (guess ? last : today)) return;
    const before = past.filter((p) => p.day <= day).at(-1);
    const value = day <= today ? (before?.value ?? 0) : at(day);
    cross.setAttribute('x1', String(x(day)));
    cross.setAttribute('x2', String(x(day)));
    cross.setAttribute('visibility', 'visible');
    readout.textContent = `Day ${day + 1}: ${formatMoney(Math.round(value))}${day > today ? ', at this pace' : ''}`;
  });
  svg.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    readout.textContent = rest;
  });
  return h('figure', { class: 'worth' }, h('h3', null, 'Net worth'), svg, readout);
}

export interface NextMove {
  title: string;
  why: string;
  gain: string;
  risk: string;
}
/** The next thing worth doing with spare money, with what it may bring and what it may cost. */
export function nextMove(state: Readonly<GameState>, data: GameData): NextMove {
  const now = state as GameState;
  const { finance, player } = state;
  const { fundReturn } = data.balance.economy;
  const costly = [...finance.debts].filter((d) => d.apr > 15).sort((a, b) => b.apr - a.apr)[0];
  const month = monthlyEssentials(now, data);
  const have = liquid(now);
  if (costly) {
    return {
      title: `Pay down: ${costly.label}`,
      why: 'No investment reliably beats what this debt costs you.',
      gain: `Saves ${costly.apr}% a year, for certain`,
      risk: 'None',
    };
  }
  if (!finance.hasBank) {
    return {
      title: 'Open a bank account',
      why: 'Cash can be taken from you in the night. Money in a bank cannot.',
      gain: 'Savings, a card, and later a loan',
      risk: 'None. It takes an ID',
    };
  }
  if (have < 2 * month) {
    return {
      title: `Keep two months at hand: ${formatMoney(Math.max(0, have))} of ${formatMoney(2 * month)}`,
      why: 'Layoffs are announced two weeks ahead. This is what makes one survivable.',
      gain: 'Little interest, a lot of sleep',
      risk: 'None',
    };
  }
  if (fundShare(now) < 0.3) {
    return {
      title: 'Put a part in the index fund',
      why: 'It is a small share of every company at once. Leave it alone for years, not weeks.',
      gain: `About ${fundReturn.normal}% a year in normal times, ${fundReturn.boom}% in a boom`,
      risk: `Down about ${-fundReturn.recession}% a year in a recession`,
    };
  }
  if (player.business === null && Object.keys(player.stores).length === 0) {
    return {
      title: 'Start a business',
      why: 'Wages stop when you do. The bank and the offices are where one begins.',
      gain: 'No upper limit, and it can be sold',
      risk: 'Slow months still cost rent and wages',
    };
  }
  if (player.housing.id !== 'owned') {
    return {
      title: 'Buy a home',
      why: 'Rent is gone at the end of the month. A mortgage payment is partly yours.',
      gain: 'You keep what you pay off',
      risk: 'Upkeep, and a price that can fall',
    };
  }
  return {
    title: 'Buy a store',
    why: 'The top of the ladder is owning the places other people work.',
    gain: 'Profit every week, and a say in the city',
    risk: 'A recession hits every store at once',
  };
}
const fundShare = (state: GameState): number => {
  const total = cushion(state);
  return total <= 0 ? 0 : 1 - liquid(state) / total;
};

export function moveSection(state: Readonly<GameState>, data: GameData): HTMLElement {
  const { title, why, gain, risk } = nextMove(state, data);
  return h(
    'section',
    { class: 'next-move' },
    h('h3', null, 'A good next step'),
    h('strong', null, title),
    h('p', null, why),
    h('p', null, h('b', null, 'Return: '), gain, h('br'), h('b', null, 'Risk: '), risk),
  );
}
