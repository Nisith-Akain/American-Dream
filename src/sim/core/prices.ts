import type { City, Figure, GameData } from '../../data/schemas/index.ts';
import type { CarState, Cents, GameState } from './types.ts';

export const toCents = (dollars: number): Cents => Math.round(dollars * 100);

export const cityOf = (state: GameState, data: GameData): City => {
  const city = data.cities[state.cityId];
  if (!city) throw new Error(`Unknown city "${state.cityId}"`);
  return city;
};

/** Today's price of something, given what it cost when the run began. */
export const priceOf = (state: GameState, figure: Figure): Cents =>
  toCents(figure.value * state.economy.priceIndex);
export const rentOf = (state: GameState, figure: Figure): Cents =>
  toCents(figure.value * state.economy.rentIndex);

export const fundValue = (state: GameState): Cents =>
  Math.round(state.finance.fundShares * state.economy.fundPrice);

export const stockValue = (state: GameState): Cents => {
  let total = 0;
  for (const id in state.finance.stocks) {
    total += state.finance.stocks[id]!.shares * (state.economy.stocks[id]?.price ?? 0);
  }
  return Math.round(total);
};

/** What a car that was paid for would sell for: a quarter gone at once, then 15% a year. */
const resale = (car: CarState | null, hour: number): Cents =>
  car && !car.stolen
    ? Math.round(car.paid * 0.75 * Math.pow(0.85, (hour - car.sinceHour) / (24 * 365)))
    : 0;
export const carValue = ({ player: { car }, hour }: GameState): Cents => resale(car, hour);
export const garageValue = ({ player: { garage }, hour }: GameState): Cents =>
  garage.reduce((sum, car) => sum + resale(car, hour), 0);

/** What every store the player owns would sell for, before the loans on them. */
export const storesValue = ({ player }: GameState): Cents => {
  let total = 0;
  for (const id in player.stores) total += player.stores[id]!.value;
  return total;
};

export const totalDebt = (state: GameState): Cents => {
  let total = 0;
  for (const debt of state.finance.debts) total += debt.balance;
  return total;
};

export const netWorth = (state: GameState): Cents => {
  const { finance, player } = state;
  // Money between friends counts, in both directions.
  let loans = 0;
  for (const id in state.npcs) loans += state.npcs[id]!.loan;
  return (
    loans +
    finance.cash +
    finance.bank +
    finance.savings +
    fundValue(state) +
    stockValue(state) +
    carValue(state) +
    garageValue(state) +
    storesValue(state) +
    (player.housing.id === 'owned' ? player.housing.homeValue : 0) +
    player.housing.deposit +
    Math.round((player.business?.invested ?? 0) / 2) -
    player.housing.owed -
    totalDebt(state)
  );
};

export const formatMoney = (cents: Cents): string => {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+$)/g, ',');
  const rest = abs % 100;
  return `${sign}$${whole}${rest === 0 || abs >= 100000 ? '' : `.${rest.toString().padStart(2, '0')}`}`;
};
