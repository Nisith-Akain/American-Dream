/** What each character is thinking, and why. Reads the state; never changes it. */
import type { GameData } from '../data/schemas/index.ts';
import { createContext } from '../sim/core/context.ts';
import type { GameState, PlaceId } from '../sim/core/types.ts';
import { scoreActions, type ScoredAction } from '../sim/npc/decisions.ts';
import { strength } from '../sim/npc/memory.ts';
import { npcPlace } from '../sim/npc/npcSystem.ts';

const ACTIONS: Record<ScoredAction['action'], string> = {
  nothing: 'Do nothing',
  invite_out: 'Invite you out',
  ask_loan: 'Ask you for a loan',
  offer_work: 'Offer you work',
  offer_couch: 'Offer a couch',
  give_gift: 'Give you something',
  share_news: 'Share news',
  ask_favor: 'Ask a favor',
  betray: 'Betray you',
  confess: 'Confide in you',
  move_away: 'Move away',
};

export interface DebugNpc {
  name: string;
  role: string;
  /** Null when off the map or gone. */
  place: PlaceId | null;
  gone: boolean;
  mood: number;
  trust: number;
  affection: number;
  respect: number;
  goal: { text: string; progress: number; status: 'active' | 'achieved' | 'failed' };
  actions: ScoredAction[];
  memories: { kind: string; strength: number; heardFrom: string | null; detail: string }[];
}

const TOP_ACTIONS = 3;
const TOP_MEMORIES = 4;

export function debugData(state: Readonly<GameState>, data: GameData): DebugNpc[] {
  // Scoring and recall only read, so the generator is never advanced.
  const ctx = createContext(state as GameState, data);
  const halfLife = data.balance.npc.memoryHalfLifeDays;
  const nameOf = (id: string): string => data.npcs.find((n) => n.id === id)?.name ?? id;
  return data.npcs.map((def) => {
    const npc = state.npcs[def.id]!;
    return {
      name: def.name,
      role: def.role,
      place: npc.gone ? null : npcPlace(def, state.hour),
      gone: npc.gone,
      mood: Math.round(npc.mood),
      trust: Math.round(npc.trust),
      affection: Math.round(npc.affection),
      respect: Math.round(npc.respect),
      goal: { text: def.goal.text, progress: Math.round(npc.goalProgress), status: npc.goalStatus },
      actions: scoreActions(state as GameState, ctx, def).slice(0, TOP_ACTIONS),
      memories: npc.memories
        .map((m) => ({
          kind: m.kind,
          strength: strength(m, state.hour, halfLife),
          heardFrom: m.source === 'gossip' && m.fromNpc !== null ? nameOf(m.fromNpc) : null,
          detail: m.detail,
        }))
        .sort((a, b) => Math.abs(b.strength) - Math.abs(a.strength))
        .slice(0, TOP_MEMORIES),
    };
  });
}

const signed = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
const words = (id: string): string => id.replaceAll('_', ' ');

function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function npcSection(npc: DebugNpc): HTMLElement {
  const where = npc.gone ? 'moved away' : npc.place ? `at the ${words(npc.place)}` : 'off the map';
  const actions = npc.actions.map((a) =>
    el(
      'li',
      'debug-action',
      `${ACTIONS[a.action]} (${a.score.toFixed(2)}): `,
      a.reasons.map((r) => `${r.why} ${signed(r.amount)}`).join(', '),
    ),
  );
  const memories = npc.memories.map((m) =>
    el(
      'li',
      'debug-memory',
      [
        `${words(m.kind)} ${signed(m.strength)}`,
        m.heardFrom ? `heard from ${m.heardFrom}` : 'saw it',
        m.detail,
      ]
        .filter(Boolean)
        .join(', '),
    ),
  );
  return el(
    'section',
    'debug-npc',
    el('h3', '', `${npc.name}, ${npc.role}`),
    el(
      'p',
      '',
      `Now ${where}. Mood ${npc.mood}, trust ${npc.trust}, affection ${npc.affection}, respect ${npc.respect}.`,
    ),
    el('p', '', `Goal: ${npc.goal.text} (${npc.goal.progress}%, ${npc.goal.status}).`),
    el('h4', '', 'Would most like to'),
    el('ol', '', ...actions),
    el('h4', '', 'Remembers'),
    memories.length > 0 ? el('ul', '', ...memories) : el('p', '', 'Nothing about you yet.'),
  );
}

export function debugPanel(state: Readonly<GameState>, data: GameData): HTMLElement {
  return el('div', 'debug', ...debugData(state, data).map(npcSection));
}
