/** What the player should be thinking about now, and the next thing with a clock on it. */
import { heldJobs, shiftStart } from '../sim/work/jobs.ts';
import type { GameData } from '../data/schemas/index.ts';
import { dayOf, HOURS_PER_DAY, hourOfDay, hoursUntil, weekdayOf } from '../sim/core/clock.ts';
import { createContext } from '../sim/core/context.ts';
import { formatMoney, netWorth, priceOf } from '../sim/core/prices.ts';
import {
  cushion,
  housingRank,
  liquid,
  modeBlocked,
  monthlyEssentials,
  ownsStores,
} from '../sim/core/status.ts';
import type { GameState, PlaceId } from '../sim/core/types.ts';
import { moveInCost } from '../sim/needs/housingSystem.ts';
import { canOwn, firstStore } from '../sim/economy/empireSystem.ts';
import { jobProspects } from '../sim/work/workSystem.ts';

export interface Goal {
  text: string;
  why: string;
  place: PlaceId | null;
  /** The window where it is done, if it is not done at a place. */
  screen?: 'stores';
  /** What has to be true first, for goals that take more than one thing. */
  steps?: { text: string; done: boolean }[];
}
export interface Deadline {
  text: string;
  hour: number;
}

/** Counters that keep hours: first hour open, and the hour they shut. */
type Hours = readonly [number, number];
const COUNTER: Partial<Record<PlaceId, Hours>> = {
  county: [8, 15],
  bank: [9, 17],
  apartments: [9, 18],
  library: [9, 20],
};
const MANAGERS: Hours = [7, 18];
const clock = (hour: number): string => `${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}`;

/**
 * The first dollars: whatever can be started right now, and failing that whatever opens first.
 */
function firstDollars(state: GameState, data: GameData): Goal {
  const now = hourOfDay(state.hour);
  const ways = [
    {
      id: 'day_labor',
      why: 'Day labor hires early in the morning. Early arrivals get picked.',
      opens: 'The day labor office opens at',
    },
    {
      id: 'collect_cans',
      why: 'Anyone can collect cans in the park. It is slow, and it is money.',
      opens: 'You can collect cans in the park from',
    },
  ].flatMap((way) => {
    const gig = data.gigs.find((g) => g.id === way.id);
    if (!gig) return [];
    // Hours until it can next be started, skipping days it does not run.
    let away = 0;
    while (away < 96) {
      const at = state.hour + away;
      const hour = hourOfDay(at);
      if (hour >= gig.from && hour <= gig.to && (gig.weekends || weekdayOf(at) < 5)) break;
      away++;
    }
    return [{ ...way, gig, away }];
  });
  // Day labor pays more, so it comes first when both are open.
  const [best] = ways.sort((a, b) => a.away - b.away);
  if (!best) return { text: 'Earn your first dollars', why: 'Look for any work.', place: null };
  return {
    text: 'Earn your first dollars',
    why:
      best.away === 0
        ? best.why
        : `Nothing is hiring at ${clock(now)}. ${best.opens} ${clock(best.gig.from)}.`,
    place: best.gig.place,
  };
}

export function currentGoal(state: GameState, data: GameData): Goal {
  const { player, finance, hour } = state;
  const { needs, housing, items, job, business } = player;
  const rank = housingRank(housing.id);
  const money = liquid(state);
  const now = hourOfDay(hour);
  const goal = (
    text: string,
    why: string,
    place: PlaceId | null = null,
    hours: Hours | undefined = place === null ? undefined : COUNTER[place],
  ): Goal => ({
    text,
    why: hours && (now < hours[0] || now >= hours[1]) ? `${why} Opens at ${clock(hours[0])}.` : why,
    place,
  });
  if (housing.eviction) {
    return goal(
      `Pay the ${formatMoney(housing.owed)} you owe in rent`,
      'The eviction stops as soon as the rent is paid. Your landlord may also agree to wait.',
      'apartments',
    );
  }
  if (needs.food < 30) {
    const served = (now >= 6 && now < 8) || (now >= 17 && now < 19);
    if (served && rank < 3) {
      return goal(
        'Eat at the shelter',
        'Meals there are free. They cost an hour in line.',
        'shelter',
      );
    }
    if (money >= 1200)
      return goal(
        'Get something to eat',
        'Below 20, hunger starts to damage your health.',
        'diner',
        [6, 22],
      );
    const meals = 'The shelter serves free meals from 6 to 8 am and 5 to 7 pm.';
    const cans = !served && now >= 6 && now < 19;
    return goal(
      'Find a way to eat',
      cans ? `${meals} Until then, cans in the park pay a little.` : meals,
      cans ? 'park' : 'shelter',
    );
  }
  if (rank < 2 && now >= 16 && now < 21 && !player.hasShelterBed) {
    return goal(
      'Check in for a bed tonight',
      'Check-in is 5 to 9 pm. The later you arrive, the fewer beds are left.',
      'shelter',
    );
  }
  // "First" means first: once anything has been earned, this is done.
  const earned = finance.incomeByDay.some((day) => day > 0);
  if (!earned && money < 2500 && dayOf(hour) < 3 && !job) return firstDollars(state, data);
  if (!items.includes('id_card')) {
    const fee = priceOf(
      state,
      createContext(state, data).data.cities[state.cityId]!.documents.stateId,
    );
    return {
      ...goal(
        'Get a state ID',
        'No ID means no payroll job, no bank account and no lease.',
        'county',
      ),
      steps: [
        { text: `Have ${formatMoney(fee)} in cash for the fee`, done: money >= fee },
        {
          text: 'Go to County services between 8 am and 3 pm',
          done: player.place === 'county' && now >= 8 && now < 15,
        },
        { text: 'Apply there. It takes 3 hours, and needs no address', done: false },
      ],
    };
  }
  // Someone this rich has better things to do than ask for work.
  if (canOwn(state, data) && !ownsStores(state)) {
    const store = firstStore(state, createContext(state, data));
    if (store) {
      return {
        ...goal(
          `Buy your first store: ${store.name.toLowerCase()}`,
          'You have the money. Somebody else runs it, and you get paid every Monday.',
        ),
        screen: 'stores',
      };
    }
  }
  if (!job && !business && !ownsStores(state)) {
    const needsClothes = !items.includes('work_clothes');
    const clothes = priceOf(state, data.national.living.workClothes);
    // Leave enough for a couple of meals.
    if (needsClothes && money >= clothes + 2000) {
      return goal('Buy work clothes', 'Most employers turn you away without them.', 'market');
    }
    const prospects = jobProspects(state, createContext(state, data));
    const best = prospects.find((p) => p.blocked === null);
    if (best) {
      return goal(
        `Find a steady job: ${best.job.title.toLowerCase()}`,
        `Your best odds right now are about ${Math.round(best.odds * 100)}%, at ${best.job.employer}. Managers are in from 7 am to 6 pm. Being clean helps.`,
        best.job.place,
        MANAGERS,
      );
    }
    if (needsClothes) {
      return goal(
        `Save for work clothes: ${formatMoney(Math.min(money, clothes))} of ${formatMoney(clothes)}`,
        'Every job still open to you needs them. Day labor hires before 7 am, and cans pay a little any time.',
        now >= 4 && now < 7 ? 'labor_office' : 'park',
      );
    }
    const applied = (title: string): boolean =>
      prospects.some((p) => p.job.title === title && p.blocked!.startsWith('They have your'));
    const next = prospects.find((p) => p.job.level === 1 && !applied(p.job.title));
    if (next) {
      const address = next.blocked!.includes('address');
      return goal(
        `Qualify for a new job: ${next.job.title.toLowerCase()}`,
        `${next.blocked}. ${address ? '' : 'Reading at the library is free, and working builds skills too.'}`.trim(),
        address ? 'county' : 'library',
      );
    }
    return goal(
      'Build skills while you wait to hear back',
      'You have applied everywhere that would take you. Reading at the library is free, and skills raise your odds.',
      'library',
    );
  }
  if (!items.includes('phone') && money >= 6000) {
    return goal('Buy a phone', 'Employers call back, and delivery work needs one.', 'market');
  }
  if (!finance.hasBank) {
    return {
      ...goal(
        'Open a bank account',
        'Cash gets stolen when you sleep outside. A bank balance does not.',
        'bank',
      ),
      steps: [
        { text: 'A state ID', done: items.includes('id_card') },
        { text: 'Go to the bank, 9 am to 5 pm', done: player.place === 'bank' },
      ],
    };
  }
  if (rank < 4) {
    const cost = moveInCost(state, createContext(state, data), 'shared_room');
    return {
      ...goal(
        `Save for a room: ${formatMoney(Math.min(money, cost))} of ${formatMoney(cost)}`,
        'That covers the first month and a deposit. The landlord also wants proof of income.',
        money >= cost ? 'apartments' : null,
      ),
      steps: [
        { text: 'A state ID', done: items.includes('id_card') },
        { text: `${formatMoney(cost)} for the first month and deposit`, done: money >= cost },
        { text: 'Pay from a job, as proof of income', done: job !== null },
        { text: 'Ask at Apartments, 9 am to 6 pm', done: false },
      ],
    };
  }
  if (
    state.mode === 'day' &&
    modeBlocked(state, data, 'week') === null &&
    modeBlocked(state, data, 'month') !== null
  ) {
    return goal(
      'Try living week by week',
      'Your days are steady enough to run on a routine.',
      null,
    );
  }
  const costs = data.balance.modes.monthExpenseMonths * monthlyEssentials(state, data);
  if (cushion(state) < costs) {
    return goal(
      `Save three months of essentials: ${formatMoney(cushion(state))} of ${formatMoney(costs)}`,
      'With that behind you, one bad week is only a bad week.',
    );
  }
  if (state.mode === 'day' && modeBlocked(state, data, 'month') === null) {
    return goal('Try living month by month', 'You have a cushion. Time can move faster now.', null);
  }
  if (rank < 5) {
    return goal(
      'Get a place of your own',
      'A studio needs credit, income and a deposit.',
      'apartments',
    );
  }
  const { endings } = data.balance;
  const worth = netWorth(state) / state.economy.priceIndex;
  const [target, name] =
    worth < endings.stable * 100
      ? [endings.stable, 'Stable']
      : worth < endings.comfortable * 100
        ? [endings.comfortable, 'Comfortable']
        : [endings.rich, 'Rich'];
  if (worth >= endings.rich * 100) {
    return goal(
      'Keep it, and keep your people',
      'You have enough to end Rich. Money is not the only thing counted.',
    );
  }
  return goal(
    `Build a net worth of ${formatMoney(Math.round(target * 100 * state.economy.priceIndex))}`,
    `That is what it takes to end the five years as ${name}. You are at ${formatMoney(netWorth(state))}.`,
  );
}

/** What will happen whether or not the player is ready, soonest first. */
export function deadlines(state: GameState, data: GameData): Deadline[] {
  const { player, finance, hour } = state;
  const { housing } = player;
  const list: Deadline[] = [];
  const add = (text: string, at: number): void => {
    if (at >= hour) list.push({ text, hour: at });
  };
  if (housing.eviction) {
    add(
      housing.eviction.stage === 'notice' ? 'Eviction goes to court' : 'Removal from your home',
      housing.eviction.nextHour,
    );
  } else if (housing.periodDays > 0) {
    add(
      `${housing.id === 'owned' ? 'Upkeep' : 'Rent'} due, ${formatMoney(housing.rent)}`,
      housing.nextDueHour,
    );
  }
  if (housing.id === 'couch') add('Your couch stay ends', housing.leaseEndsHour);
  for (const debt of finance.debts)
    add(`${debt.label} due, ${formatMoney(debt.minPayment)}`, debt.nextDueHour);
  for (const def of data.npcs) {
    const npc = state.npcs[def.id]!;
    if (npc.loan < 0 && !npc.gone)
      add(`Repay ${def.name.split(' ')[0]} ${formatMoney(-npc.loan)}`, npc.loanDueHour);
  }
  for (const job of heldJobs(player)) {
    if (job.endsHour !== undefined) add('Your last day at work', job.endsHour);
  }
  if (state.mode === 'day') {
    if (housingRank(housing.id) < 2 && !player.hasShelterBed) {
      add('Shelter check-in closes', hour + hoursUntil(hour, 21));
    }
    const jobs = heldJobs(player);
    for (const job of jobs) {
      const def = data.jobs.find((one) => one.id === job.id);
      if (!def) continue;
      for (let day = 0; day < 7; day++) {
        const start = (dayOf(hour) + day) * HOURS_PER_DAY + shiftStart(job, def);
        if (
          start >= hour &&
          def.days.includes(weekdayOf(start)) &&
          job.lastShiftDay !== dayOf(start)
        ) {
          add(jobs.length > 1 ? `${def.title} shift starts` : 'Your shift starts', start);
          break;
        }
      }
    }
  }
  return list.sort((a, b) => a.hour - b.hour);
}
export const nextDeadline = (state: GameState, data: GameData): Deadline | null =>
  deadlines(state, data)[0] ?? null;

export function timeUntil(from: number, to: number): string {
  const hours = to - from;
  if (hours <= 0) return 'now';
  if (hours < 24) return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(hours / 24);
  return `in ${days} ${days === 1 ? 'day' : 'days'}`;
}
