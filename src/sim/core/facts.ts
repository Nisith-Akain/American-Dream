import type { Condition, GameData } from '../../data/schemas/index.ts';
import { dayOf, isWeekend, summerness, yearOf } from './clock.ts';
import { netWorth, stockValue } from './prices.ts';
import { debtLoad, friendCount, gunsOf, housingRank, partnerOf } from './status.ts';
import type { GameState, ItemId, NeedId, SkillId } from './types.ts';

type Fact = string | number | boolean;

function npcFact(state: GameState, npcId: string, field: string): Fact {
  const npc = state.npcs[npcId];
  if (!npc) return false;
  switch (field) {
    case 'met':
      return npc.met;
    case 'gone':
      return npc.gone;
    case 'employed':
      return npc.employed;
    case 'trust':
      return npc.trust;
    case 'affection':
      return npc.affection;
    case 'respect':
      return npc.respect;
    case 'mood':
      return npc.mood;
    case 'romance':
      return npc.romance;
    case 'owes_you':
      return npc.loan > 0;
    case 'you_owe':
      return npc.loan < 0;
    default:
      throw new Error(`Unknown NPC fact "${field}"`);
  }
}

/**
 * Looks up a named fact used by event and dialogue conditions. Money is in day-one dollars, so
 * a condition written against a price keeps matching that price as inflation moves both.
 */
export function readFact(state: GameState, data: GameData, name: string, self?: string): Fact {
  const dot = name.indexOf('.');
  if (dot > 0) {
    const rest = name.slice(dot + 1);
    switch (name.slice(0, dot)) {
      case 'need':
        return state.player.needs[rest as NeedId];
      case 'skill':
        return state.player.skills[rest as SkillId];
      case 'has':
        return rest === 'bank'
          ? state.finance.hasBank
          : state.player.items.includes(rest as ItemId);
      case 'flag':
        return state.events.flags[rest] ?? 0;
      case 'npc': {
        const [id, field] = rest.split('.') as [string, string];
        return npcFact(state, id === 'self' ? (self ?? '') : id, field);
      }
    }
  }
  const { player, finance, economy } = state;
  const dollar = 100 * economy.priceIndex;
  switch (name) {
    case 'money':
      return (finance.cash + finance.bank + finance.savings) / dollar;
    case 'savings':
      return finance.savings / dollar;
    case 'debt':
      return debtLoad(state) / dollar;
    case 'networth':
      return netWorth(state) / dollar;
    case 'credit':
      return finance.credit;
    case 'day':
      return dayOf(state.hour);
    case 'year':
      return yearOf(state.hour);
    case 'season':
      return summerness(state.hour) > 0.75
        ? 'summer'
        : summerness(state.hour) < 0.25
          ? 'winter'
          : 'mild';
    case 'weekend':
      return isWeekend(state.hour);
    case 'housing':
      return player.housing.id;
    case 'housing_rank':
      return housingRank(player.housing.id);
    case 'rent_owed':
      return player.housing.owed / dollar;
    case 'eviction':
      return player.housing.eviction !== null;
    case 'job':
      return player.job?.id ?? 'none';
    case 'employed':
      return player.job !== null;
    case 'track':
      return data.jobs.find((j) => j.id === player.job?.id)?.track ?? 'none';
    case 'job_level':
      return data.jobs.find((j) => j.id === player.job?.id)?.level ?? 0;
    case 'performance':
      return player.job?.performance ?? 0;
    case 'days_on_job':
      return player.job?.daysWorked ?? 0;
    case 'business':
      return player.business?.kind ?? 'none';
    case 'stores':
      return Object.keys(player.stores).length;
    case 'phase':
      return economy.phase;
    case 'weather':
      return state.world.weather;
    case 'mode':
      return state.mode;
    case 'friends':
      return friendCount(state, 60);
    case 'partner':
      return partnerOf(state) !== null;
    case 'armed':
      return player.law.carrying && gunsOf(player).length > 0;
    case 'record':
      return player.law.record;
    case 'reputation':
      return player.reputation;
    case 'car':
      return player.car === null ? 'none' : player.car.stolen ? 'stolen' : 'own';
    case 'charged':
      return player.law.charge !== null;
    case 'fighting':
      return player.fighting;
    case 'stocks':
      return stockValue(state) / 100;
    case 'collapses':
      return player.collapses.length;
    case 'city':
      return state.cityId;
    case 'sleeping_rough':
      return player.housing.id === 'street';
    default:
      throw new Error(`Unknown fact "${name}"`);
  }
}

export function holds(
  state: GameState,
  data: GameData,
  [name, op, wanted]: Condition,
  self?: string,
): boolean {
  const actual = readFact(state, data, name, self);
  switch (op) {
    case '==':
      return actual === wanted;
    case '!=':
      return actual !== wanted;
    case '>=':
      return (actual as number) >= (wanted as number);
    case '<=':
      return (actual as number) <= (wanted as number);
    case '>':
      return (actual as number) > (wanted as number);
    case '<':
      return (actual as number) < (wanted as number);
    case 'in':
      return (wanted as Fact[]).includes(actual);
    case 'not_in':
      return !(wanted as Fact[]).includes(actual);
  }
}

export const allHold = (
  state: GameState,
  data: GameData,
  conditions: readonly Condition[],
  self?: string,
): boolean => conditions.every((condition) => holds(state, data, condition, self));
