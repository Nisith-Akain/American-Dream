/** Shopping: anything on the shelves, for its price, and what owning things does for a person. */
import type { Good } from '../../data/schemas/index.ts';
import type { Ctx } from '../core/context.ts';
import { dayOf } from '../core/clock.ts';
import { hashSeed } from '../core/rng.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { housingRank } from '../core/status.ts';
import { NEED_IDS, type Action, type ActionOption, type GameState } from '../core/types.ts';
import { ownsHere } from '../economy/empireSystem.ts';
import { dollars } from './law.ts';

/** What the loan shop pays for something used, as a share of its price today. */
const RESALE = 0.3;
/** The most calm a day that owning things can bring, however many there are. */
const MOST_COMFORT = 2.5;

export const goodsAt = (ctx: Ctx, place: string): Good[] =>
  ctx.data.goods.filter((good) => (good.places as string[]).includes(place));
export const owned = (state: Readonly<GameState>, good: Good): number =>
  state.player.things[good.id] ?? 0;
const hasRoom = (state: GameState): boolean => housingRank(state.player.housing.id) >= 3;

/** The calm that a player's things bring each day. The second of anything adds nothing. */
export function comfortOf(state: GameState, ctx: Ctx): number {
  let sum = 0;
  for (const id in state.player.things) {
    const good = ctx.data.goods.find((g) => g.id === id);
    if (good?.comfort && (!good.needsRoom || hasRoom(state))) sum += good.comfort;
  }
  return Math.min(MOST_COMFORT, sum);
}

/** One thing a day is cheaper in every shop with enough on its shelves. */
export const DEAL = 0.65;
export function dealAt(state: Readonly<GameState>, ctx: Ctx, place: string): Good | null {
  const goods = goodsAt(ctx, place);
  if (goods.length < 3) return null;
  // Its own small dice, so that looking at a shelf never changes what happens next.
  return goods[hashSeed(`${state.seed}:${place}:${dayOf(state.hour)}`) % goods.length]!;
}

/** What the player pays. In a store of their own, only what it cost the store. */
const priceHere = (state: GameState, ctx: Ctx, good: Good): number =>
  Math.round(
    dollars(state, good.price) *
      (ownsHere(state, ctx)
        ? 0.5
        : dealAt(state, ctx, state.player.place)?.id === good.id
          ? DEAL
          : 1),
  );

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  if (action.type !== 'buy' && action.type !== 'sell_thing') return null;
  const good = ctx.data.goods.find((g) => g.id === action.good);
  if (!good) return null;
  if (action.type === 'sell_thing') {
    if (state.player.place !== 'loan_shop') return block('The loan shop buys used things');
    return owned(state, good) > 0 ? allow() : block('You do not have one');
  }
  const price = priceHere(state, ctx, good);
  if (!(good.places as string[]).includes(state.player.place)) {
    return block('Not sold here', 0, price);
  }
  if (good.needsRoom && !hasRoom(state)) {
    return block('You need a place of your own to put it', 0, price);
  }
  return payable(state, 0, price);
}

function use(state: GameState, ctx: Ctx, good: Good): void {
  const { lastDone } = state.player;
  const today = dayOf(state.hour);
  const before = lastDone['treat_day'] === today ? (lastDone['treat_count'] ?? 0) : 0;
  lastDone['treat_day'] = today;
  lastDone['treat_count'] = before + 1;
  // The fifth treat of the day does little. Food still fills, and soap still cleans.
  const fresh = Math.pow(0.6, before);
  for (const need of NEED_IDS) {
    const change = good.use[need];
    if (change === undefined) continue;
    const plain = need === 'food' || need === 'hygiene';
    ctx.changeNeed(need, plain ? change : change * fresh, good.name);
  }
}

export const shopSystem: GameSystem = {
  id: 'shop',

  onDay(state, ctx) {
    const comfort = comfortOf(state, ctx);
    if (comfort > 0) ctx.changeNeed('calm', comfort, 'Your own things');
  },

  getActions(state, ctx) {
    const options: ActionOption[] = [];
    for (const good of goodsAt(ctx, state.player.place)) {
      const action: Action = { type: 'buy', good: good.id };
      options.push(option(action, good.name, 'shop', check(state, action, ctx)!, good.blurb));
    }
    if (state.player.place === 'loan_shop') {
      for (const id in state.player.things) {
        const good = ctx.data.goods.find((g) => g.id === id);
        if (!good) continue;
        const action: Action = { type: 'sell_thing', good: id };
        const many = owned(state, good) > 1 ? ` (you have ${owned(state, good)})` : '';
        options.push(
          option(
            action,
            `${good.name}${many}`,
            'shop',
            check(state, action, ctx)!,
            'They pay about a third of the price.',
          ),
        );
      }
    }
    return options;
  },

  handleAction(state, action, ctx) {
    const result = check(state, action, ctx);
    if (!result) return false;
    if (result.blocked !== null) return true;
    if (action.type !== 'buy' && action.type !== 'sell_thing') return false;
    const good = ctx.data.goods.find((g) => g.id === action.good)!;
    const { things } = state.player;
    if (action.type === 'buy') {
      ctx.changeMoney(-result.cost, 'Shopping');
      if (good.comfort !== undefined) things[good.id] = owned(state, good) + 1;
      use(state, ctx, good);
    } else {
      ctx.changeMoney(Math.round(dollars(state, good.price) * RESALE), 'Sold your things');
      const left = owned(state, good) - 1;
      state.player.things = Object.fromEntries(
        Object.entries(things).flatMap(([id, n]) =>
          id !== good.id ? [[id, n]] : left > 0 ? [[id, left]] : [],
        ),
      );
    }
    return true;
  },
};
