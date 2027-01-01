import type { DialogueIntent, DialogueLine, GameData } from '../../data/schemas/index.ts';
import { monthName } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import { allHold } from '../core/facts.ts';
import { cityOf } from '../core/prices.ts';
import type { GameState, Memory } from '../core/types.ts';
import { strength } from './memory.ts';

/** Lines grouped by intent. A cache of the data files only, never of game state. */
const indexes = new WeakMap<GameData, Map<DialogueIntent, DialogueLine[]>>();
function linesFor(data: GameData, intent: DialogueIntent): DialogueLine[] {
  let index = indexes.get(data);
  if (!index) {
    index = new Map();
    for (const line of data.dialogue) {
      const group = index.get(line.intent);
      if (group) group.push(line);
      else index.set(line.intent, [line]);
    }
    indexes.set(data, index);
  }
  return index.get(intent) ?? [];
}

const firstName = (ctx: Ctx, id: string | null): string =>
  ctx.data.npcs.find((n) => n.id === id)?.name.split(' ')[0] ?? 'someone';

export function fillIn(
  state: GameState,
  ctx: Ctx,
  text: string,
  npcId: string | null,
  memory?: Memory,
): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => {
    switch (key) {
      case 'player':
        return state.player.name;
      case 'npc':
        return firstName(ctx, npcId);
      case 'city':
        return cityOf(state, ctx.data).name;
      case 'month':
        return monthName(memory?.hour ?? state.hour);
      case 'detail':
        return memory?.detail || 'that';
      case 'from':
        return firstName(ctx, memory?.fromNpc ?? null);
      case 'goal':
        return ctx.data.npcs.find((n) => n.id === npcId)?.goal.text ?? '';
      default:
        return whole;
    }
  });
}

/** Picks a line this character has not said yet, preferring their own over shared ones. */
export function chooseLine(
  state: GameState,
  ctx: Ctx,
  npcId: string,
  intent: DialogueIntent,
  memory?: Memory,
): string | null {
  const npc = state.npcs[npcId]!;
  const fits = linesFor(ctx.data, intent).filter(
    (line) =>
      (line.npc === npcId || line.npc === 'any') &&
      (memory === undefined ||
        (line.memory === memory.kind &&
          line.text.includes('{from}') === (memory.source === 'gossip'))) &&
      allHold(state, ctx.data, line.conditions, npcId),
  );
  if (fits.length === 0) return null;
  let fresh = fits.filter((line) => !npc.said.includes(line.id));
  if (fresh.length === 0) {
    // Everything has been said once. Start over rather than go silent.
    const spent = new Set(fits.map((line) => line.id));
    npc.said = npc.said.filter((id) => !spent.has(id));
    fresh = fits;
  }
  const own = fresh.filter((line) => line.npc === npcId);
  const line = ctx.rng.pick(own.length > 0 && ctx.rng.chance(0.8) ? own : fresh);
  npc.said.push(line.id);
  return fillIn(state, ctx, line.text, npcId, memory);
}

/** The strongest thing on this person's mind that they have a line for. */
export function recall(state: GameState, ctx: Ctx, npcId: string): string | null {
  const { memoryHalfLifeDays } = ctx.data.balance.npc;
  const npc = state.npcs[npcId]!;
  const ranked = npc.memories
    .map((memory) => ({ memory, felt: Math.abs(strength(memory, state.hour, memoryHalfLifeDays)) }))
    .filter((entry) => entry.felt > 0.12)
    .sort((a, b) => b.felt - a.felt);
  for (const { memory } of ranked.slice(0, 5)) {
    const line = chooseLine(state, ctx, npcId, 'memory', memory);
    if (line !== null) return line;
  }
  return null;
}

export function say(state: GameState, npcId: string, ...parts: (string | null)[]): void {
  const text = parts.filter((part) => part !== null && part !== '').join(' ');
  if (text !== '') state.events.speech = { npc: npcId, text, hour: state.hour };
}
