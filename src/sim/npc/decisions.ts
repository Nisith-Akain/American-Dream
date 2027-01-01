import type { EventDef, NpcDef } from '../../data/schemas/index.ts';
import { DAYS_PER_YEAR, HOURS_PER_DAY, dayOf } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import { housingRank } from '../core/status.ts';
import type { GameState } from '../core/types.ts';
import { opinion } from './memory.ts';

export type Initiative = NonNullable<EventDef['initiative']>;

export interface ScoredAction {
  action: Initiative | 'nothing';
  score: number;
  /** What pushed the score up or down, strongest first. */
  reasons: { why: string; amount: number }[];
}

type Parts = [why: string, amount: number][];

/** Scores everything a character could decide to do about the player. Reads state only. */
export function scoreActions(state: GameState, ctx: Ctx, def: NpcDef): ScoredAction[] {
  const npc = state.npcs[def.id]!;
  const { traits } = def;
  const { player, economy } = state;
  const view = opinion(state, npc, ctx.data.balance.npc.memoryHalfLifeDays);
  const affection = (npc.affection - 40) / 60;
  const trust = (npc.trust - 40) / 60;
  const respect = (npc.respect - 40) / 60;
  const mood = (npc.mood - 50) / 50;
  const broke = !npc.employed;
  const hardTimes = economy.phase === 'recession' || economy.phase === 'slowdown';
  const rough = housingRank(player.housing.id) <= 1;
  const goalDone = npc.goalStatus !== 'active';
  const no = -5;

  const table: Record<Initiative | 'nothing', Parts> = {
    nothing: [['keeping to themselves', 0.3]],
    invite_out: [
      ['likes you', affection * 0.6],
      ['good mood', mood * 0.2],
      ['remembers how you treated them', view * 0.15],
      ['patient', traits.patience * 0.15],
    ],
    ask_loan: [
      ['trusts you', trust * 0.4],
      ['out of work', broke ? 0.35 : 0],
      ['hard times', hardTimes ? 0.12 : 0],
      ['chasing a goal', npc.goalStatus === 'active' ? traits.ambition * 0.25 : 0],
      ['money already between you', npc.loan !== 0 ? no : 0],
      ['too proud', npc.respect > 70 ? -0.1 : 0],
    ],
    offer_work: [
      ['respects you', respect * 0.45],
      ['generous', traits.generosity * 0.25],
      ['you need work', player.job || player.business ? -0.1 : 0.25],
      ['has nothing to offer', npc.employed ? 0 : no],
      ['remembers how you treated them', view * 0.2],
      ['jobs are scarce', hardTimes ? -0.15 : 0],
    ],
    offer_couch: [
      ['has a couch', def.canHost ? 0 : no],
      ['you are sleeping rough', rough ? 0.45 : no],
      ['likes you', affection * 0.7],
      ['generous', traits.generosity * 0.3],
      ['remembers how you treated them', view * 0.3],
      ['you stayed recently', recentCouch(state) ? no : 0],
    ],
    give_gift: [
      ['generous', traits.generosity * 0.35],
      ['likes you', affection * 0.4],
      ['good mood', mood * 0.15],
      ['remembers how you treated them', view * 0.25],
      ['out of work', broke ? -0.4 : 0],
    ],
    share_news: [
      ['sees trouble coming', economy.nextPhase ? 0.35 : 0],
      ['trusts you', trust * 0.25],
      ['honest', traits.honesty * 0.2],
    ],
    ask_favor: [
      ['trusts you', trust * 0.35],
      ['ambitious', traits.ambition * 0.25],
      ['short of patience', (1 - traits.patience) * 0.12],
    ],
    betray: [
      ['dishonest', (0.5 - traits.honesty) * 0.9],
      ['ambitious', traits.ambition * 0.3],
      ['not close to you', affection * -0.6],
      ['remembers how you treated them', view * -0.35],
      ['bad mood', mood * -0.2],
    ],
    confess: [
      ['honest', traits.honesty * 0.25],
      ['likes you', affection * 0.45],
      ['having a bad time', mood < 0 ? -mood * 0.4 : -0.15],
    ],
    move_away: [
      ['settled here', -0.35],
      ['goal is behind them', goalDone ? 0.55 : -0.3],
      ['would miss you', affection * -0.35],
      ['out of work', broke ? 0.2 : 0],
      ['too soon', dayOf(state.hour) < DAYS_PER_YEAR ? no : 0],
      ['you are together', npc.romance === 'partner' ? no : 0],
    ],
  };
  return (Object.keys(table) as (Initiative | 'nothing')[])
    .map((action) => {
      const reasons = table[action]
        .filter(([, amount]) => amount !== 0)
        .map(([why, amount]) => ({ why, amount }))
        .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
      return { action, score: reasons.reduce((sum, r) => sum + r.amount, 0), reasons };
    })
    .sort((a, b) => b.score - a.score);
}

export const recentCouch = (state: GameState): boolean =>
  dayOf(state.hour) - (state.player.lastDone['couch'] ?? -999) < 90;

/** Decides, with a little seeded unpredictability. Mostly the best option wins. */
export function decide(state: GameState, ctx: Ctx, def: NpcDef): ScoredAction[] {
  const { decisionNoise } = ctx.data.balance.npc;
  return scoreActions(state, ctx, def)
    .map((option) => ({
      option,
      roll: option.score + ctx.rng.range(-decisionNoise, decisionNoise),
    }))
    .sort((a, b) => b.roll - a.roll)
    .map(({ option }) => option);
}

export const daysSinceContact = (state: GameState, npcId: string): number =>
  (state.hour - state.npcs[npcId]!.lastContactHour) / HOURS_PER_DAY;
