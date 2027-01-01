/** Shares of single companies: riskier than the index fund, and they can go to nothing. */
import type { GameData, Stock } from '../../data/schemas/index.ts';
import { DAYS_PER_YEAR, dayOf, isWeekend } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, type Check } from '../core/options.ts';
import { formatMoney } from '../core/prices.ts';
import { worldRng } from '../core/rng.ts';
import type { Action, Cents, GameState } from '../core/types.ts';

/** Trading days kept for the price chart. */
export const HISTORY = 90;
const TRADING_DAYS = 252;
const QUARTER = 91;

/** Gives every company a price. Also covers companies added after a run began. */
export function listStocks(state: GameState, data: GameData): void {
  for (const def of data.stocks) {
    const price = Math.round(def.price * 100);
    state.economy.stocks[def.id] ??= { price, history: [price] };
  }
}

/** What the player's shares in one company are worth today. */
export const holdingValue = (state: GameState, id: string): Cents =>
  Math.round((state.finance.stocks[id]?.shares ?? 0) * (state.economy.stocks[id]?.price ?? 0));

function tradeCheck(
  state: GameState,
  ctx: Ctx,
  action: Extract<Action, { type: 'buy_stock' | 'sell_stock' }>,
): Check {
  const market = state.economy.stocks[action.stock];
  if (!market || action.amount <= 0) return block('Not listed');
  if (!state.finance.hasBank) return block('You need a bank account');
  if (!state.player.items.includes('phone') && state.player.place !== 'bank') {
    return block('You need a phone, or go to the bank');
  }
  if (market.price <= 0) return block('The company failed');
  if (action.type === 'sell_stock') {
    return action.amount <= holdingValue(state, action.stock)
      ? allow()
      : block('You own less than that');
  }
  return action.amount <= ctx.funds() ? allow() : block('Not enough money', 0, action.amount);
}

export const checkTrade = tradeCheck;

/** The first day of each company's quarter, spread out so news does not come all at once. */
const reportsToday = (day: number, index: number): boolean => (day + index * 7) % QUARTER === 60;

function letGo({ finance }: GameState, id: string): void {
  finance.stocks = Object.fromEntries(Object.entries(finance.stocks).filter(([k]) => k !== id));
}

function fail(state: GameState, ctx: Ctx, def: Stock): void {
  state.economy.stocks[def.id]!.price = 0;
  const text = `${def.name} files for bankruptcy. Its shares are worth nothing`;
  state.economy.headlines.push({ hour: state.hour, text });
  const owned = state.finance.stocks[def.id];
  if (!owned) return;
  letGo(state, def.id);
  ctx.notice('bad', `${text}. You had put in ${formatMoney(owned.paid)}.`);
  ctx.moment(`Lost ${formatMoney(owned.paid)} when ${def.name} failed.`, 38);
}

export const stockSystem: GameSystem = {
  id: 'stocks',

  onDay(state, ctx) {
    if (isWeekend(state.hour)) return;
    const { economy, finance } = state;
    const { economy: tuning, stocks: rules } = ctx.data.balance;
    const rng = worldRng(state, ctx.rng, 'stocks');
    const bell = (): number => (rng.next() + rng.next() + rng.next() - 1.5) * 2;
    const daily = Math.sqrt(1 / TRADING_DAYS);
    // The same yearly return the index fund is built on, so neither is a free lunch.
    const market = tuning.fundReturn[economy.phase] / 100 / TRADING_DAYS + bell() * 0.15 * daily;
    const day = dayOf(state.hour);
    ctx.data.stocks.forEach((def, index) => {
      const quote = economy.stocks[def.id];
      if (!quote || quote.price <= 0) return;
      const drag = def.dividend / TRADING_DAYS;
      let change = market * def.beta + bell() * def.volatility * daily - drag;
      if (reportsToday(day, index)) {
        const good = rng.chance(economy.phase === 'recession' ? 0.35 : 0.52);
        const size = rules.earningsJump * (0.5 + def.volatility * 2) * rng.range(0.4, 1.4);
        change += good ? size : -size;
        const text = rng.pick(good ? def.good : def.bad);
        economy.headlines.push({ hour: state.hour, text });
        const owned = finance.stocks[def.id];
        if (owned) {
          ctx.notice(good ? 'good' : 'bad', `${text}. Your shares move with it.`);
          const paid = (holdingValue(state, def.id) * def.dividend * QUARTER) / DAYS_PER_YEAR;
          ctx.changeMoney(paid, `Dividend from ${def.name}`);
        }
      }
      quote.price = Math.max(1, Math.round(quote.price * Math.max(0.2, 1 + change)));
      if (quote.price < rules.failBelow * 100) fail(state, ctx, def);
      quote.history.push(quote.price);
      if (quote.history.length > HISTORY) quote.history.shift();
    });
    if (economy.headlines.length > 40) economy.headlines.splice(0, economy.headlines.length - 40);
  },

  getActions(state, ctx) {
    if (!state.finance.hasBank) return [];
    const money = ctx.funds();
    return ctx.data.stocks.flatMap((def) => {
      const quote = state.economy.stocks[def.id]!;
      const value = holdingValue(state, def.id);
      const make = (type: 'buy_stock' | 'sell_stock', amount: Cents, label: string) => {
        const action = { type, stock: def.id, amount };
        return option(action, label, 'stock', tradeCheck(state, ctx, action));
      };
      const buys = [10_000, 50_000, 250_000, 1_000_000, 5_000_000, 25_000_000]
        .filter((amount) => amount <= money)
        .slice(-3);
      return [
        ...(quote.price > 0 ? buys : []).map((amount) =>
          make('buy_stock', amount, `Buy ${formatMoney(amount)}`),
        ),
        ...(value >= 200 ? [make('sell_stock', Math.round(value / 2), 'Sell half')] : []),
        ...(value > 0 ? [make('sell_stock', value, 'Sell all')] : []),
      ];
    });
  },

  handleAction(state, action, ctx) {
    if (action.type !== 'buy_stock' && action.type !== 'sell_stock') return false;
    if (tradeCheck(state, ctx, action).blocked !== null) return true;
    const def = ctx.data.stocks.find((s) => s.id === action.stock)!;
    const { price } = state.economy.stocks[def.id]!;
    const { stocks } = state.finance;
    if (action.type === 'buy_stock') {
      ctx.changeMoney(-action.amount, `Bought ${def.name} shares`);
      const owned = (stocks[def.id] ??= { shares: 0, paid: 0 });
      owned.shares += action.amount / price;
      owned.paid += action.amount;
      return true;
    }
    const owned = stocks[def.id]!;
    const part = action.amount / holdingValue(state, def.id);
    owned.shares *= 1 - part;
    owned.paid = Math.round(owned.paid * (1 - part));
    if (owned.shares * price < 5) letGo(state, def.id);
    ctx.changeMoney(action.amount, `Sold ${def.name} shares`);
    return true;
  },
};
