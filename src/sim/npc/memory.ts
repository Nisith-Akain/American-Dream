import { HOURS_PER_DAY } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import type { GameState, Memory, NpcState } from '../core/types.ts';

const MAX_MEMORIES = 24;

/** How strongly a memory is felt now. Important ones never drop below their floor. */
export function strength(memory: Memory, hour: number, halfLifeDays: number): number {
  const days = (hour - memory.hour) / HOURS_PER_DAY;
  const left = memory.floor + (1 - memory.floor) * Math.pow(0.5, days / halfLifeDays);
  return memory.weight * left;
}

/** Everything an NPC remembers about the player, added up. About -2 to 2. */
export function opinion(state: GameState, npc: NpcState, halfLifeDays: number): number {
  let total = 0;
  for (const memory of npc.memories) total += strength(memory, state.hour, halfLifeDays);
  return Math.max(-2, Math.min(2, total));
}

export function forgetWeakest(state: GameState, npc: NpcState, halfLifeDays: number): void {
  while (npc.memories.length > MAX_MEMORIES) {
    let weakest = 0;
    let least = Infinity;
    npc.memories.forEach((memory, index) => {
      const felt = Math.abs(strength(memory, state.hour, halfLifeDays));
      if (felt < least) {
        least = felt;
        weakest = index;
      }
    });
    npc.memories.splice(weakest, 1);
  }
}

/** Once a day, people tell their friends what the player did. */
export function spreadGossip(state: GameState, ctx: Ctx): void {
  const { memoryHalfLifeDays, gossipShare, gossipChancePerDay } = ctx.data.balance.npc;
  for (const def of ctx.data.npcs) {
    const teller = state.npcs[def.id]!;
    if (teller.gone || teller.memories.length === 0) continue;
    for (const link of def.links) {
      if (!ctx.rng.chance(gossipChancePerDay * link.strength * 2)) continue;
      const listener = state.npcs[link.to]!;
      if (listener.gone) continue;
      let best: Memory | null = null;
      let bestStrength = 0.22;
      for (const memory of teller.memories) {
        const felt = Math.abs(strength(memory, state.hour, memoryHalfLifeDays));
        if (felt <= bestStrength) continue;
        // Nobody needs to hear the same story twice, whoever tells it.
        if (listener.memories.some((m) => m.kind === memory.kind && m.hour === memory.hour))
          continue;
        best = memory;
        bestStrength = felt;
      }
      if (!best) continue;
      const weight = best.weight * gossipShare * (0.5 + link.strength / 2);
      listener.memories.push({ ...best, weight, floor: 0, source: 'gossip', fromNpc: def.id });
      ctx.changeRelationship(link.to, {
        trust: weight * 22,
        respect: weight * 12,
        affection: weight * 8,
      });
      forgetWeakest(state, listener, memoryHalfLifeDays);
    }
  }
}
