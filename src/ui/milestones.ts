/** The milestones part of the You screen: what has been reached, and the next few to aim for. */
import { dayOf } from '../sim/core/clock.ts';
import type { GameState } from '../sim/core/types.ts';
import { MILESTONES } from '../sim/life/milestones.ts';
import { h } from './dom.ts';

const line = (label: string, value: string, note?: string): HTMLElement =>
  h(
    'div',
    { class: 'row' },
    h('dt', null, label),
    h('dd', null, value, note !== undefined && h('small', null, note)),
  );

export function milestoneSection(state: Readonly<GameState>): HTMLElement {
  const reached = state.events.milestones ?? [];
  const next = MILESTONES.filter((def) => !reached.some((m) => m.id === def.id)).slice(0, 3);
  return h(
    'div',
    null,
    h('h3', null, `Milestones: ${reached.length} of ${MILESTONES.length}`),
    h(
      'dl',
      { class: 'rows' },
      ...next.map((def) => {
        const [have, need] = def.progress(state);
        return line('Next', def.title, need > 1 ? `${have} of ${need}` : undefined);
      }),
      ...[...reached].reverse().map((m) => line('Reached', m.title, `Day ${dayOf(m.hour) + 1}`)),
    ),
  );
}
