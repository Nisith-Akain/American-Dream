/** Talking to someone, and what they remember about the player. */
import type { NpcDef } from '../data/schemas/index.ts';
import { monthName } from '../sim/core/clock.ts';
import type { Action, NpcState } from '../sim/core/types.ts';
import { h, refill } from './dom.ts';
import { actionButton, first, portrait } from './parts.ts';
import type { Session } from './session.ts';

const MEMORIES: Record<string, string> = {
  broke_up: 'the breakup',
  evicted: 'the eviction',
  fired: 'you getting fired',
  gift: 'your gift',
  good_date: 'a good evening',
  good_tenant: 'you paying rent on time',
  hard_worker: 'how hard you worked',
  hired: 'you hiring them',
  lent_money: 'you lending them money',
  payday: 'your payday loan',
  rent_late: 'you paying rent late',
  repaid_loan: 'you paying them back',
  violence: 'what you did to someone',
  stiffed_loan: 'you not paying them back',
};
/** A plain phrase for a kind of memory, such as "repaid_loan". */
const phrase = (kind: string): string => MEMORIES[kind] ?? kind.replace(/_/g, ' ');

/** The things this person is most likely to bring up. */
export function recentWords(npc: NpcState): HTMLElement[] {
  const strongest = [...npc.memories]
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
    .slice(0, 2);
  if (strongest.length === 0) return [];
  return [
    h(
      'p',
      { class: 'remembers' },
      `Remembers: ${strongest
        .map(
          (m) =>
            `${phrase(m.kind)} (${monthName(m.hour)}${m.source === 'gossip' ? ', heard about it' : ''})`,
        )
        .join(', ')}.`,
    ),
  ];
}
export function closeness(npc: NpcState): string {
  if (npc.romance === 'partner') return 'Your partner';
  if (npc.romance === 'dating') return 'You are seeing each other';
  if (npc.affection >= 65) return 'A close friend';
  if (npc.affection >= 40) return 'Friendly';
  if (npc.trust < 25) return 'Does not trust you';
  return npc.met ? 'Knows your face' : 'You have not met';
}

export function talkWindow(
  session: Session,
  def: NpcDef,
  act: (action: Action) => void,
): { el: HTMLElement; refresh(): void } {
  const el = h('div', { class: 'talk' });
  const openedAt = session.state.hour;
  const draw = (): void => {
    const { state } = session;
    const npc = state.npcs[def.id]!;
    const { speech } = state.events;
    const said = speech?.npc === def.id && speech.hour >= openedAt ? speech.text : null;
    const options = session.engine
      .getActions()
      .filter(
        ({ action, enabled }) =>
          (action.type === 'talk' && action.npc === def.id) ||
          // The foreman is who hands out the work.
          (def.id === 'ray' && enabled && action.type === 'gig' && action.gig === 'day_labor'),
      )
      .sort((a, b) => Number(b.action.type === 'gig') - Number(a.action.type === 'gig'));
    refill(
      el,
      h(
        'div',
        { class: 'talk-who' },
        portrait(def.look, 5),
        h(
          'div',
          null,
          h('p', { class: 'talk-role' }, `${def.role}.`),
          h('p', null, `${closeness(npc)}.`),
        ),
      ),
      h('p', { class: 'speech', role: 'status' }, said ?? def.blurb),
      options.length > 0
        ? h(
            'div',
            { class: 'action-group two' },
            ...options.map((o, i) => actionButton(o, (picked) => act(picked.action), i + 1)),
          )
        : h('p', { class: 'panel-note' }, `${first(def)} has somewhere to be.`),
    );
  };
  draw();
  return { el, refresh: draw };
}
