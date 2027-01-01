/** Who the player is on day one, and what they begin with. Nobody, with nothing, unless asked. */
import type { GameData, Person } from '../../data/schemas/index.ts';
import { createContext } from '../core/context.ts';
import { SKILL_IDS, type Cents, type GameState, type ItemId } from '../core/types.ts';
import { startingWage } from './workSystem.ts';

/** The most anybody can begin with: a million dollars. */
export const MOST_START: Cents = 100_000_000;
export interface Start {
  /** In the bank on the first morning. */
  money: Cents;
  /** With a first job, one that suits the person. */
  job: boolean;
}
export const NO_START: Start = { money: 0, job: false };

export const personDef = (data: GameData, id: string | undefined): Person =>
  data.balance.people.find((one) => one.id === id) ?? data.balance.people[0]!;

/** Changes a life that has not begun yet. The first person, with nothing, leaves it as it is. */
export function giveHeadStart(
  state: GameState,
  data: GameData,
  who: string | undefined,
  { money, job }: Start,
): void {
  const { player, finance } = state;
  const person = personDef(data, who);
  const own = (item: ItemId): void => {
    if (!player.items.includes(item)) player.items.push(item);
  };
  for (const skill of SKILL_IDS)
    player.skills[skill] = person.skills[skill] ?? player.skills[skill];
  Object.assign(player.needs, person.needs);
  player.fighting = person.fighting ?? player.fighting;
  player.reputation = person.reputation ?? player.reputation;
  finance.credit = person.credit ?? finance.credit;
  person.items.forEach(own);
  for (const [track, days] of Object.entries(person.experience)) player.experience[track] = days;

  const sum = Math.min(MOST_START, Math.max(0, Math.round(money)));
  if (sum > 0) {
    // An account takes an ID, and on the street cash would be gone by morning.
    own('id_card');
    finance.hasBank = true;
    finance.bank = sum;
    finance.ledger.push({
      hour: state.hour,
      amount: sum,
      reason: 'What you began with',
      balance: sum,
    });
    finance.netWorthHistory = [{ day: 0, value: sum }];
  }
  if (job) {
    const def = data.jobs.find(({ id }) => id === person.job)!;
    def.requires.items.forEach(own);
    player.job = {
      id: def.id,
      startedHour: state.hour,
      hourlyWage: startingWage(state, createContext(state, data), def),
      performance: data.balance.work.performanceStart,
      warnings: 0,
      daysWorked: 0,
      // Today's shift is there to be worked, and missing it is forgiven.
      lastShiftDay: -1,
      unpaidGross: 0,
      lastRaiseHour: state.hour,
    };
  }
}
