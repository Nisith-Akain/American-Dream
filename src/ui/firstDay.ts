/** The first day's short list: what to do, what is done, and how long is left. */
import { dayOf, hourOfDay } from '../sim/core/clock.ts';
import { housingRank } from '../sim/core/status.ts';
import type { GameState } from '../sim/core/types.ts';
import { h } from './dom.ts';

export interface FirstDayStep {
  text: string;
  done: boolean;
}

/** Null after the first day, once hidden, or when everything on the list is done. */
export function firstDay(state: Readonly<GameState>, hidden: boolean): FirstDayStep[] | null {
  if (hidden || dayOf(state.hour) > 0 || state.mode !== 'day') return null;
  const { player, finance, reasons } = state;
  const left = 21 - hourOfDay(state.hour);
  const bed = player.hasShelterBed || housingRank(player.housing.id) >= 2;
  const ate = Object.entries(reasons.today.food).some(([, amount]) => amount > 0);
  const steps = [
    {
      text: 'Earn some money: cans in the park, or day labor early',
      done: finance.incomeByDay.some((day) => day > 0),
    },
    { text: 'Eat: the shelter is free 6-8 am and 5-7 pm', done: ate },
    {
      text:
        left > 0
          ? `Check in for a bed from 5 pm, ${left} ${left === 1 ? 'hour' : 'hours'} before check-in shuts`
          : 'Check-in has shut: sleep outside tonight',
      done: bed,
    },
  ];
  return steps.every((step) => step.done) ? null : steps;
}

export function firstDayCard(steps: FirstDayStep[], onHide: () => void): HTMLElement {
  return h(
    'section',
    { class: 'first-day', 'aria-label': 'Your first day' },
    h(
      'div',
      { class: 'first-day-top' },
      h('h3', null, 'Your first day'),
      h('button', { type: 'button', class: 'plain', onClick: onHide }, 'Hide'),
    ),
    h(
      'ul',
      null,
      ...steps.map((step) =>
        h('li', { class: step.done ? 'done' : '' }, `${step.done ? '✓' : '○'} ${step.text}`),
      ),
    ),
    h(
      'details',
      { 'data-key': 'bars' },
      h('summary', null, 'What do the bars mean?'),
      h(
        'p',
        null,
        'They run 0 to 100. Low food or sleep drains health; at 0 you wake in hospital. Select a bar to see why it moved.',
      ),
    ),
  );
}

/** The current goal's chain of requirements, where it has one. */
export function goalCard(title: string, steps: FirstDayStep[]): HTMLElement {
  return h(
    'section',
    { class: 'first-day', 'aria-label': 'Your goal' },
    h('h3', null, title),
    h(
      'ul',
      null,
      ...steps.map((step) =>
        h('li', { class: step.done ? 'done' : '' }, `${step.done ? '✓' : '○'} ${step.text}`),
      ),
    ),
  );
}
