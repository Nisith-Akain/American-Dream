/** What money buys once there is enough of it: stores, and a say in where the city goes. */
import type { GameData, Project, Store } from '../../data/schemas/index.ts';
import { weekdayOf } from '../core/clock.ts';
import { clamp, type Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { cityOf, formatMoney, netWorth } from '../core/prices.ts';
import { changeReputation, liquid } from '../core/status.ts';
import type { Action, ActionOption, Cents, GameState, StoreState } from '../core/types.ts';

const byId = <T extends { id: string }>(list: readonly T[], id: string): T | undefined =>
  list.find((one) => one.id === id);

/** Local spending power compared with a mid-priced city. */
const localScale = (state: GameState, data: GameData): number =>
  cityOf(state, data).wages.dishwasher.value / 17.2;

// ---------------------------------------------------------------- influence

export interface Influence {
  /** Change per month on top of what the economy does by itself. */
  prices: number;
  wages: number;
  rents: number;
  /** -1 to 1: towards a slump or towards a boom. */
  confidence: number;
}

/** How hard the player is leaning on the economy, through their stores and what they pay for. */
export function influenceOf(state: GameState, data: GameData): Influence {
  const sum: Influence = { prices: 0, wages: 0, rents: 0, confidence: 0 };
  const { empire } = data.balance;
  for (const id in state.player.stores) {
    const store = state.player.stores[id]!;
    const weight = byId(data.stores, id)?.weight ?? 0;
    sum.prices += { low: -1, fair: 0, high: 1 }[store.price] * weight * empire.pricePush;
    sum.wages += { low: -1, fair: 0, good: 1 }[store.pay] * weight * empire.wagePush;
  }
  for (const id in state.economy.projects) {
    const effects = byId(data.projects, id)?.effects;
    sum.prices += effects?.prices ?? 0;
    sum.wages += effects?.wages ?? 0;
    sum.rents += effects?.rents ?? 0;
    sum.confidence += effects?.confidence ?? 0;
  }
  sum.confidence = clamp(sum.confidence, -1, 1);
  return sum;
}

export function projectCost(state: GameState, data: GameData, project: Project): Cents {
  const cheaper = state.player.stores['radio_station'] ? 1 - data.balance.empire.radioDiscount : 1;
  return Math.round(project.cost * cheaper * state.economy.priceIndex) * 100;
}

// ------------------------------------------------------------------- stores

export function storePrice(
  state: GameState,
  data: GameData,
  def: Store,
  owned?: Pick<StoreState, 'standing' | 'renovated'>,
): Cents {
  const { valueByPhase, renovateCost } = data.balance.empire;
  const { standing, renovated } = owned ?? { standing: 50, renovated: 0 };
  const dollars =
    def.price *
    localScale(state, data) *
    state.economy.priceIndex *
    valueByPhase[state.economy.phase] *
    (0.75 + standing / 200) *
    // Money put into the building does not all come back.
    (1 + renovated * renovateCost * 0.7);
  return Math.round(dollars / 100) * 10_000;
}

type Policy = Pick<StoreState, 'price' | 'pay' | 'standing' | 'renovated'>;

/** An ordinary week in a store, before luck and tax. */
export function weeklyProfit(
  state: GameState,
  data: GameData,
  def: Store,
  { price, pay, standing, renovated }: Policy,
  luck = 1,
): Cents {
  const { empire, businessDemand } = data.balance;
  const local = localScale(state, data);
  const { economy } = state;
  const pricing = empire.prices[price];
  const traffic =
    pricing.traffic *
    (0.75 + standing / 200) *
    (1 + renovated * empire.renovateGain) *
    Math.pow(businessDemand[economy.phase], def.cyclical) *
    luck;
  const volume = def.sales * local * economy.priceIndex * traffic;
  // Only what the store itself adds can be priced up or down. The rest is what the goods cost.
  const margin = volume * (1 - def.goods) * pricing.price;
  const wages =
    def.staffHours *
    cityOf(state, data).wages.dishwasher.value *
    economy.wageIndex *
    empire.payrollShare *
    empire.pay[pay].cost;
  const fixed = def.fixed * local * economy.priceIndex;
  return Math.round((margin - wages - fixed) * 100);
}

/** Where a store's standing ends up if nothing changes. */
export function standingGoal(state: GameState, data: GameData, store: Policy): number {
  const { empire } = data.balance;
  return clamp(
    50 +
      empire.prices[store.price].standing +
      empire.pay[store.pay].standing +
      store.renovated * 6 +
      (state.player.reputation - 50) * 0.25,
    0,
    100,
  );
}

const NEW_STORE: Policy = { price: 'fair', pay: 'fair', standing: 50, renovated: 0 };
export const expectedProfit = (state: GameState, data: GameData, def: Store): Cents =>
  weeklyProfit(state, data, def, NEW_STORE);

export interface StoreOffer {
  price: Cents;
  upFront: Cents;
  loan: Cents;
  /** Per month. */
  payment: Cents;
}
export function storeOffer(
  state: GameState,
  data: GameData,
  def: Store,
  down: 30 | 100,
): StoreOffer {
  const { loanApr, loanMonths } = data.balance.empire;
  const price = storePrice(state, data, def);
  const upFront = Math.round((price * down) / 100);
  const loan = price - upFront;
  const monthly = loanApr / 1200;
  const payment = Math.round((loan * monthly) / (1 - Math.pow(1 + monthly, -loanMonths)));
  return { price, upFront, loan, payment };
}

/** Whether the player owns the kind of store they are standing in. */
export const ownsHere = (state: GameState, ctx: Ctx): boolean => {
  for (const id in state.player.stores) {
    if (byId(ctx.data.stores, id)?.place === state.player.place) return true;
  }
  return false;
};

/** Rich enough, in day-one dollars, to be thinking about this. */
export const canOwn = (state: Readonly<GameState>, data: GameData): boolean =>
  netWorth(state as GameState) / 100 / state.economy.priceIndex >= data.balance.empire.unlock ||
  Object.keys(state.player.stores).length > 0;

function letGo(state: GameState, id: string): void {
  state.player.stores = Object.fromEntries(
    Object.entries(state.player.stores).filter(([other]) => other !== id),
  );
}

/** Ends ownership. The loan is settled from the price, and a shortfall stays as a debt. */
function giveUp(state: GameState, ctx: Ctx, id: string, share: number, reason: string): Cents {
  const { finance } = state;
  const loan = finance.debts.find((d) => d.store === id);
  const left = Math.round(state.player.stores[id]!.value * share) - (loan?.balance ?? 0);
  finance.debts = finance.debts.filter((d) => d !== loan);
  letGo(state, id);
  if (left >= 0) ctx.changeMoney(left, reason);
  else ctx.addDebt('bill', -left, 'Left over from a store loan');
  return left;
}

/** The bank takes a store whose loan has not been paid. */
export function seizeStore(state: GameState, ctx: Ctx, id: string): void {
  const def = byId(ctx.data.stores, id);
  if (!def || !state.player.stores[id]) return;
  giveUp(state, ctx, id, 0.8, 'Left over after the bank sold the store');
  ctx.changeCredit(ctx.data.balance.credit.eviction, 'Store taken by the bank');
  ctx.moment(`Lost the ${lower(def.name)} to the bank.`, 70);
  ctx.crisis('the bank took a store');
}
const lower = (name: string): string => name.charAt(0).toLowerCase() + name.slice(1);

// ------------------------------------------------------------------ actions

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  const { data } = ctx;
  const { player, finance } = state;
  const { empire } = data.balance;
  switch (action.type) {
    case 'buy_store': {
      const def = byId(data.stores, action.store);
      if (!def || ![30, 100].includes(action.down)) return null;
      const { price, upFront } = storeOffer(state, data, def, action.down);
      if (player.stores[def.id]) return block('It is yours already', 0, upFront);
      if (!player.items.includes('id_card')) return block('Needs a state ID', 0, upFront);
      if (!finance.hasBank) return block('Needs a bank account', 0, upFront);
      if (player.law.term !== null) return block('Not from a cell', 0, upFront);
      if (action.down < 100) {
        if (finance.credit < empire.minCredit) {
          return block(
            `The bank wants credit of ${empire.minCredit}. Yours is ${Math.round(finance.credit)}`,
            0,
            upFront,
          );
        }
        const wanted = Math.round((price * empire.netWorthShare) / 100) * 100;
        if (netWorth(state) < wanted) {
          return block(`The bank wants a net worth of ${formatMoney(wanted)}`, 0, upFront);
        }
      }
      return payable(state, 0, upFront);
    }
    case 'sell_store':
    case 'set_store':
      return player.stores[action.store] ? allow() : null;
    case 'renovate_store': {
      const store = player.stores[action.store];
      if (!store) return null;
      const cost = Math.round((store.value * empire.renovateCost) / 100) * 100;
      return store.renovated >= empire.renovateMost
        ? block('Nothing left to improve')
        : payable(state, 0, cost);
    }
    case 'fund_project': {
      const project = byId(data.projects, action.project);
      if (!project) return null;
      const cost = projectCost(state, data, project);
      const running = Object.keys(state.economy.projects);
      if (running.includes(project.id)) return block('Under way', 0, cost);
      if (running.length >= empire.mostProjects) {
        return block(`${empire.mostProjects} things at a time is plenty`, 0, cost);
      }
      if (!finance.hasBank) return block('Needs a bank account', 0, cost);
      return payable(state, 0, cost);
    }
    default:
      return null;
  }
}

function buy(state: GameState, ctx: Ctx, def: Store, down: 30 | 100): void {
  const { price, upFront, loan, payment } = storeOffer(state, ctx.data, def, down);
  const first = Object.keys(state.player.stores).length === 0;
  ctx.changeMoney(-upFront, `Bought the ${lower(def.name)}`);
  if (loan > 0) {
    ctx.addDebt('store', loan, `Loan for the ${lower(def.name)}`);
    const debt = state.finance.debts.at(-1)!;
    debt.minPayment = payment;
    debt.store = def.id;
  }
  state.player.stores[def.id] = {
    ...{ sinceHour: state.hour, paid: price, value: price, renovated: 0, lastProfit: 0 },
    ...{ price: 'fair', pay: 'fair', standing: 50 },
  };
  ctx.moment(`Bought the ${lower(def.name)}.`, first ? 82 : 66);
  ctx.notice(
    'good',
    first
      ? `The ${lower(def.name)} is yours. Your name goes over the door, somebody else opens it in the morning, and you get paid every Monday.`
      : `The ${lower(def.name)} is yours too.`,
  );
}

export const empireSystem: GameSystem = {
  id: 'empire',

  onDay(state, ctx) {
    const { data, rng } = ctx;
    const { empire } = data.balance;
    const { stores } = state.player;
    const ids = Object.keys(stores);
    if (ids.length === 0) return;
    const payday = weekdayOf(state.hour) === 0;
    let total = 0;
    for (const id of ids) {
      const def = byId(data.stores, id);
      const store = stores[id]!;
      if (!def) continue;
      if (payday) {
        const [low, high] = empire.luck;
        let profit = weeklyProfit(state, data, def, store, rng.range(low, high));
        if (store.pay === 'low' && store.standing < 35 && rng.chance(empire.strikeChance)) {
          // No sales, and the rent and power bills come anyway.
          profit =
            -Math.round(def.fixed * localScale(state, data) * state.economy.priceIndex) * 100;
          store.standing = Math.max(0, store.standing - 6);
          ctx.notice(
            'bad',
            `The staff of your ${lower(def.name)} walked out for a week. They want fair pay.`,
          );
        }
        const tax = profit > 0 ? Math.round(profit * empire.tax) : 0;
        state.finance.taxesPaid += tax;
        store.lastProfit = profit - tax;
        total += store.lastProfit;
        store.standing += (standingGoal(state, data, store) - store.standing) * empire.standingPace;
      }
      store.value = storePrice(state, data, def, store);
    }
    if (!payday) return;
    ctx.changeMoney(total, ids.length === 1 ? 'Your store, this week' : 'Your stores, this week');
    if (total > 0) state.finance.incomeByDay[state.finance.incomeByDay.length - 1]! += total;
  },

  onMonth(state, ctx) {
    const { economy, player } = state;
    let name = 0;
    for (const id in player.stores) {
      const { price, pay } = player.stores[id]!;
      name += { low: 0.3, fair: 0, high: -0.4 }[price] + { low: -0.5, fair: 0, good: 0.4 }[pay];
      name += byId(ctx.data.stores, id)?.reputation ?? 0;
    }
    if (name !== 0) changeReputation(state, clamp(name, -3, 3));
    const left: Record<string, number> = {};
    for (const [id, months] of Object.entries(economy.projects)) {
      if (months > 1) left[id] = months - 1;
      else {
        const project = byId(ctx.data.projects, id);
        if (project) ctx.notice('info', `It has run its course: ${lower(project.name)}.`);
      }
    }
    economy.projects = left;
  },

  getActions(state, ctx) {
    const { data } = ctx;
    if (!canOwn(state, data)) return [];
    const options: ActionOption[] = [];
    const add = (action: Action, label: string, hint?: string): void => {
      const result = check(state, action, ctx);
      if (result) options.push(option(action, label, 'empire', result, hint));
    };
    for (const def of data.stores) {
      const store = state.player.stores[def.id];
      if (store) {
        const loan = state.finance.debts.find((d) => d.store === def.id)?.balance ?? 0;
        const left = Math.round(store.value * (1 - data.balance.empire.saleFee)) - loan;
        add(
          { type: 'renovate_store', store: def.id },
          'Renovate',
          'More customers, and worth more. Twice at most.',
        );
        add(
          { type: 'sell_store', store: def.id },
          'Sell it',
          `You keep about ${formatMoney(left)} after the fee${loan > 0 ? ' and the loan' : ''}.`,
        );
        continue;
      }
      for (const down of [30, 100] as const) {
        const { loan, payment } = storeOffer(state, data, def, down);
        add(
          { type: 'buy_store', store: def.id, down },
          down === 100 ? 'Pay it all' : 'Pay 30% now',
          down === 100
            ? 'No loan, no payments.'
            : `The bank lends ${formatMoney(loan)}. ${formatMoney(payment)} a month.`,
        );
      }
    }
    for (const project of data.projects) {
      add({ type: 'fund_project', project: project.id }, project.name, project.blurb);
    }
    return options;
  },

  handleAction(state, action, ctx) {
    const result = check(state, action, ctx);
    if (!result) {
      return ['buy_store', 'sell_store', 'set_store', 'renovate_store', 'fund_project'].includes(
        action.type,
      );
    }
    if (result.blocked !== null) return true;
    const { data } = ctx;
    const { stores } = state.player;
    switch (action.type) {
      case 'buy_store':
        buy(state, ctx, byId(data.stores, action.store)!, action.down);
        break;
      case 'sell_store': {
        const name = lower(byId(data.stores, action.store)!.name);
        const share = 1 - data.balance.empire.saleFee;
        const left = giveUp(state, ctx, action.store, share, `Sold the ${name}`);
        ctx.notice('info', `The ${name} has a new owner. You came away with ${formatMoney(left)}.`);
        break;
      }
      case 'set_store':
        if (action.price in data.balance.empire.prices && action.pay in data.balance.empire.pay) {
          Object.assign(stores[action.store]!, { price: action.price, pay: action.pay });
        }
        break;
      case 'renovate_store': {
        const store = stores[action.store]!;
        const def = byId(data.stores, action.store)!;
        ctx.changeMoney(-result.cost, `Renovated the ${lower(def.name)}`);
        store.renovated++;
        store.value = storePrice(state, data, def, store);
        break;
      }
      case 'fund_project': {
        const project = byId(data.projects, action.project)!;
        ctx.changeMoney(-result.cost, project.name);
        state.economy.projects[project.id] = project.months;
        changeReputation(state, project.reputation);
        const text = project.headline.replace('{name}', state.player.name);
        state.economy.headlines.push({ hour: state.hour, text });
        if (state.economy.headlines.length > 12) state.economy.headlines.shift();
        ctx.notice('info', `News: ${text}.`);
        ctx.moment(`${project.name}, and the whole city felt it.`, 58);
        break;
      }
    }
    return true;
  },
};

/** What could be bought right now with 30% down, cheapest first. */
export const firstStore = (state: GameState, ctx: Ctx): Store | null =>
  ctx.data.stores.find(
    (def) =>
      !state.player.stores[def.id] &&
      check(state, { type: 'buy_store', store: def.id, down: 30 }, ctx)?.blocked === null &&
      // Not down to the last dollar.
      liquid(state) > storeOffer(state, ctx.data, def, 30).upFront * 1.15,
  ) ?? null;
