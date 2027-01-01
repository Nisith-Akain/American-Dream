import type { GameData } from '../data/schemas/index.ts';
import { dateLabel, dayOf, timeLabel } from '../sim/core/clock.ts';
import { formatMoney, netWorth } from '../sim/core/prices.ts';
import { liquid, monthlyExpenses, monthlyIncome } from '../sim/core/status.ts';
import { NEED_IDS, type GameState, type NeedId } from '../sim/core/types.ts';
import { explain, h } from './dom.ts';
import { currentGoal, nextDeadline, timeUntil } from './goals.ts';
import { countTo } from './recap.ts';
import { NEED_EFFECTS, NEED_NAMES } from './parts.ts';

export interface Hud {
  el: HTMLElement;
  update(state: Readonly<GameState>): void;
}

const signed = (value: number): string => `${value > 0 ? '+' : '-'}${Math.abs(value).toFixed(0)}`;

function whyNeed(state: Readonly<GameState>, need: NeedId): HTMLElement[] {
  const rows: HTMLElement[] = [h('p', null, NEED_EFFECTS[need])];
  for (const [title, reasons] of [
    ['Today', state.reasons.today[need]],
    ['Yesterday', state.reasons.yesterday[need]],
  ] as const) {
    const list = Object.entries(reasons)
      .filter(([, amount]) => Math.abs(amount) >= 0.5)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, 5);
    if (list.length === 0) continue;
    rows.push(
      h('strong', null, title),
      h('ul', null, ...list.map(([why, amount]) => h('li', null, `${signed(amount)} ${why}`))),
    );
  }
  return rows;
}

/** Time, money, five needs, the goal and the next deadline. Nothing else is always on screen. */
export function createHud(data: GameData, onGoal: () => void): Hud {
  let state: Readonly<GameState>;
  const date = h('span', { class: 'hud-date' });
  const clock = h('span', { class: 'hud-clock' });
  const time = explain(
    h('div', { class: 'hud-time', tabIndex: 0, 'data-tap': true }, date, clock),
    () => [
      h(
        'p',
        null,
        `Day ${dayOf(state.hour) + 1} of 1,825, year ${Math.min(5, Math.ceil((dayOf(state.hour) + 1) / 365))} of 5. It is ${state.world.temperature}°F.`,
      ),
      state.world.weather === 'clear'
        ? null
        : h('p', null, 'Sleeping outside is harder on you in this weather.'),
    ],
  );
  const amount = h('span', { class: 'hud-amount' });
  const money = explain(
    h('div', { class: 'hud-money', tabIndex: 0, 'data-tap': true }, amount),
    () => {
      const recent = state.finance.ledger.slice(-5).reverse();
      return [
        h(
          'p',
          null,
          `Cash ${formatMoney(state.finance.cash)}, bank ${formatMoney(state.finance.bank)}, savings ${formatMoney(state.finance.savings)}.`,
        ),
        h(
          'p',
          null,
          `Last 30 days you earned ${formatMoney(monthlyIncome(state))}. A frugal month costs about ${formatMoney(monthlyExpenses(state, data))}.`,
        ),
        h('p', null, `Net worth ${formatMoney(netWorth(state))}.`),
        recent.length > 0 &&
          h(
            'ul',
            null,
            ...recent.map((entry) =>
              h(
                'li',
                null,
                `${entry.amount > 0 ? '+' : ''}${formatMoney(entry.amount)} ${entry.reason}`,
              ),
            ),
          ),
      ];
    },
  );

  const needs = {} as Record<NeedId, { el: HTMLElement; value: HTMLElement; name: HTMLElement }>;
  for (const need of NEED_IDS) {
    const value = h('span', { class: 'need-value' });
    const name = h('span', { class: 'need-name' }, NEED_NAMES[need]);
    const el = explain(
      h(
        'div',
        { class: 'need', tabIndex: 0, 'data-tap': true, 'data-need': need },
        h('span', { class: 'need-ring' }, value),
        name,
      ),
      () => whyNeed(state, need),
    );
    needs[need] = { el, value, name };
  }

  const goalText = h('span', { class: 'goal-text' });
  const goal = explain(
    h(
      'button',
      { type: 'button', class: 'hud-goal', 'data-key': 'goal', onClick: onGoal },
      goalText,
    ),
    () => {
      const now = currentGoal(state as GameState, data);
      return [h('p', null, now.why), now.place && h('p', null, 'Select this to walk there.')];
    },
  );
  const deadline = h('div', { class: 'hud-deadline' });

  const el = h(
    'header',
    { class: 'hud', 'aria-label': 'Your situation' },
    h('div', { class: 'hud-top' }, time, money),
    h('div', { class: 'hud-needs' }, ...NEED_IDS.map((need) => needs[need].el)),
    h('div', { class: 'hud-next' }, goal, deadline),
  );
  // The money runs to its new sum, so that a change is seen and not only read afterwards.
  let shown: number | null = null;
  let target = 0;
  let stopCount = (): void => undefined;
  function showMoney(next: number, day: boolean): void {
    if (shown !== null && next === target) return;
    stopCount();
    target = next;
    const still = shown === null || !day || document.documentElement.classList.contains('still');
    amount.classList.toggle('rising', !still && next > (shown ?? 0));
    stopCount = countTo(
      shown ?? next,
      next,
      (value) => {
        shown = value;
        set(amount, formatMoney(value));
        if (value === next) amount.classList.remove('rising');
      },
      still,
    );
  }
  const set = (node: HTMLElement, text: string): void => {
    if (node.textContent !== text) node.textContent = text;
  };
  return {
    el,
    update(next) {
      state = next;
      set(date, dateLabel(state.hour));
      set(clock, timeLabel(state.hour));
      showMoney(liquid(state), state.mode === 'day');
      for (const need of NEED_IDS) {
        const value = Math.round(state.player.needs[need]);
        const low = value < 20 ? 'danger' : value < 40 ? 'low' : '';
        const part = needs[need];
        set(part.value, String(value));
        part.el.style.setProperty('--full', `${value}%`);
        // Not by color alone.
        set(part.name, `${NEED_NAMES[need]}${low === 'danger' ? ' !' : ''}`);
        part.el.dataset['level'] = low;
      }
      set(goalText, currentGoal(state as GameState, data).text);
      const due = nextDeadline(state as GameState, data);
      set(deadline, due ? `${due.text} ${timeUntil(state.hour, due.hour)}` : 'Nothing is due');
    },
  };
}
