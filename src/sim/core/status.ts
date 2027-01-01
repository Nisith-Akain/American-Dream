/** Read-only questions about the state that several systems and the interface ask. */
import { heldJobs } from '../work/jobs.ts';
import type { GameData } from '../../data/schemas/index.ts';
import { HOURS_PER_DAY } from './clock.ts';
import { cityOf, fundValue, priceOf, totalDebt } from './prices.ts';
import {
  GUNS,
  HOUSING_IDS,
  type Arm,
  type Cents,
  type GameState,
  type Gun,
  type HousingId,
  type Mode,
  type PlaceId,
  type PlayerState,
} from './types.ts';

export const housingRank = (id: HousingId): number => HOUSING_IDS.indexOf(id);
/** The building the player's own bed is in, or null without one. */
export function bedPlace({ player }: Readonly<GameState>): PlaceId | null {
  if (player.housing.id === 'owned') return 'home';
  if (player.housing.id === 'motel') return 'motel';
  if (housingRank(player.housing.id) >= 2) return 'apartments';
  return player.hasShelterBed ? 'shelter' : null;
}

export const gunsOf = ({ items }: Readonly<PlayerState>): Gun[] =>
  GUNS.filter((gun) => items.includes(gun));
/** Everything the player could hit or shoot with right now. */
export const armsOf = (player: Readonly<PlayerState>): Arm[] => [
  'fist',
  ...(player.items.includes('bat') ? (['bat'] as const) : []),
  ...(player.law.carrying ? gunsOf(player) : []),
];
/** What is in their hand: what they last chose, or else the most serious thing they have. */
export const armOf = (player: Readonly<PlayerState>): Arm => {
  const arms = armsOf(player);
  return player.weapon && arms.includes(player.weapon) ? player.weapon : arms.at(-1)!;
};
export const isGun = (arm: Arm): arm is Gun => (GUNS as readonly Arm[]).includes(arm);
export const isHoused = (state: GameState): boolean => housingRank(state.player.housing.id) >= 2;
export const hasKitchen = (state: GameState): boolean =>
  housingRank(state.player.housing.id) >= 4 || state.player.housing.id === 'couch';
/** Somewhere mail can reach the player. The caseworker can arrange one without a home. */
export const hasAddress = (state: GameState): boolean =>
  isHoused(state) || (state.events.flags['mail_address'] ?? 0) > 0;
export const liquid = (state: GameState): Cents =>
  state.finance.cash + state.finance.bank + state.finance.savings;

/** 0-100. Crime lowers it, decency raises it. */
export function changeReputation({ player }: GameState, amount: number): void {
  player.reputation = Math.max(0, Math.min(100, player.reputation + amount));
}
export const reputationName = (reputation: number): string =>
  reputation < 15
    ? 'People cross the street'
    : reputation < 32
      ? 'Bad news'
      : reputation < 45
        ? 'Talked about'
        : reputation < 57
          ? 'Nobody in particular'
          : reputation < 75
            ? 'Well liked'
            : 'Respected';

/** Everything that could be spent within a few days, the index fund included. */
export const cushion = (state: GameState): Cents => liquid(state) + fundValue(state);

export const monthlyIncome = (state: GameState): Cents => {
  const days = state.finance.incomeByDay;
  let total = 0;
  for (let i = Math.max(0, days.length - 30); i < days.length; i++) total += days[i]!;
  return total;
};

/** Utilities, insurance, clothes and everything else that comes with having a life. */
export const monthlyBills = (
  state: GameState,
  data: GameData,
  housing = state.player.housing.id,
): Cents => {
  const { billsByHousing, incomeShare, incomeFloor } = data.balance.living;
  // Wages stand in for how expensive services are locally.
  const local = cityOf(state, data).wages.dishwasher.value / 17.2;
  const base = billsByHousing[housing] * local * state.economy.priceIndex * 100;
  const above = Math.max(0, monthlyIncome(state) - incomeFloor * 100);
  return Math.round(base + above * incomeShare);
};

/** What the player can show they earn: recent pay, or what their job promises if that is more. */
export const provenIncome = (state: GameState, data: GameData): Cents => {
  let promised = 0;
  for (const job of heldJobs(state.player)) {
    const def = data.jobs.find((j) => j.id === job.id);
    // About 15% goes to tax.
    if (def) promised += (job.hourlyWage * def.hours * def.days.length * 52 * 0.85) / 12;
  }
  return Math.max(monthlyIncome(state), Math.round(promised));
};

/** Insurance, gas and repairs for every car that is really the player's, per month. */
export const carUpkeep = (state: GameState, data: GameData): Cents => {
  let dollars = 0;
  for (const car of [state.player.car, ...state.player.garage]) {
    if (!car || car.stolen) continue;
    dollars += data.cars.find((c) => c.id === car.id)?.month ?? data.balance.street.carMonth;
  }
  return Math.round(dollars * 100 * state.economy.priceIndex);
};
export const ownsStores = (state: Readonly<GameState>): boolean => {
  for (const _ in state.player.stores) return true;
  return false;
};

/** Rent, groceries, phone, transport and debt payments: what has to be paid whatever happens. */
export const monthlyEssentials = (state: GameState, data: GameData): Cents => {
  const city = cityOf(state, data);
  const { housing, items } = state.player;
  let total = Math.round((priceOf(state, city.food.groceriesWeek) * 30) / 7);
  if (housing.periodDays > 0) total += Math.round((housing.rent * 30) / housing.periodDays);
  if (items.includes('phone')) total += priceOf(state, data.national.living.prepaidPhoneMonth);
  if (items.includes('bus_pass')) total += priceOf(state, city.transport.monthlyPass);
  total += carUpkeep(state, data);
  for (const debt of state.finance.debts) total += debt.minPayment;
  return total;
};

/** What a frugal month costs right now, bills included. */
export const monthlyExpenses = (state: GameState, data: GameData): Cents =>
  monthlyEssentials(state, data) + monthlyBills(state, data);

/** Null when the mode is available, otherwise the reason it is not. */
export const modeBlocked = (state: GameState, data: GameData, mode: Mode): string | null => {
  if (mode === 'day') return null;
  const { player } = state;
  if (housingRank(player.housing.id) < 3) return 'You need a place of your own first';
  if (player.housing.eviction) return 'Deal with the eviction first';
  // The longest-held job counts, whichever was worked last.
  const held = heldJobs(player).map((job) => job.startedHour);
  const stores = Object.values(player.stores).map((store) => store.sinceHour);
  const steady = held.length > 0 ? held : player.business ? [player.business.startedHour] : stores;
  const since = steady.length > 0 ? Math.min(...steady) : undefined;
  if (since === undefined) return 'You need steady income first';
  const stable = data.balance.modes.weekStableDays;
  if (state.hour - since < stable * HOURS_PER_DAY) return `Hold your job for ${stable} days first`;
  if (mode === 'week') return null;
  if (housingRank(player.housing.id) < 4) return 'You need a real lease first';
  const months = data.balance.modes.monthExpenseMonths;
  if (cushion(state) < months * monthlyEssentials(state, data)) {
    return `Save ${months} months of essentials first`;
  }
  return null;
};

export const friendCount = (state: GameState, affection: number): number => {
  let count = 0;
  for (const npc of Object.values(state.npcs)) {
    if (npc.met && !npc.gone && npc.affection >= affection) count++;
  }
  return count;
};
export const partnerOf = (state: GameState): string | null => {
  for (const id in state.npcs) if (state.npcs[id]!.romance === 'partner') return id;
  return null;
};
export const debtLoad = (state: GameState): number => {
  let owed = totalDebt(state) + state.player.housing.owed;
  // These are backed by something worth as much.
  for (const debt of state.finance.debts) {
    if (debt.kind === 'mortgage' || debt.kind === 'store') owed -= debt.balance;
  }
  return owed;
};
