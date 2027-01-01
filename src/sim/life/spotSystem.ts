/** What each shop is known for: one short game a day, with a prize for doing it well. */
import type { Spot } from '../../data/schemas/index.ts';
import { dayOf, hourOfDay } from '../core/clock.ts';
import { clamp, type Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { formatMoney } from '../core/prices.ts';
import { changeReputation } from '../core/status.ts';
import type { GameState, PlaceId } from '../core/types.ts';
import { dollars } from './law.ts';

/** Each further one on the same day gives this share of the one before, so none is a living. */
const FADE = 0.5;
/** How often a game of luck ends in each prize, from worst to best. */
const LUCK = [45, 32, 17, 6];

export const spotAt = (ctx: Ctx, place: PlaceId): Spot | undefined =>
  ctx.data.spots.find((spot) => spot.place === place);

const clock = (hour: number): string => `${hour % 12 || 12} ${hour % 24 < 12 ? 'am' : 'pm'}`;

function check(state: GameState, spot: Spot): Check {
  const { player } = state;
  const [from, to] = spot.open;
  const cost = dollars(state, spot.cost);
  if (player.place !== spot.place) return block('Not here', spot.hours, cost);
  const hour = hourOfDay(state.hour);
  if (!((hour >= from && hour < to) || hour + 24 < to)) {
    return block(`Open ${clock(from)} to ${clock(to)}`, spot.hours, cost);
  }
  if (player.lastDone[`spot_${spot.id}`] === dayOf(state.hour)) {
    return block('Once a day. Come back tomorrow', spot.hours, cost);
  }
  if (player.needs.health < 15) return block('You can barely stand', spot.hours, cost);
  return cost > 0 ? payable(state, spot.hours, cost) : allow(spot.hours);
}

function pay(state: GameState, ctx: Ctx, spot: Spot, score: number): void {
  const { player } = state;
  const today = dayOf(state.hour);
  const before = player.lastDone['spot_day'] === today ? (player.lastDone['spot_count'] ?? 0) : 0;
  player.lastDone['spot_day'] = today;
  player.lastDone['spot_count'] = before + 1;
  const fresh = FADE ** before;
  const prize = spot.prizes[score]!;
  const won = Math.round(dollars(state, prize.money ?? 0) * fresh);
  if (won > 0) ctx.changeMoney(won, spot.title);
  if (prize.food) ctx.changeNeed('food', prize.food, spot.title);
  if (prize.hygiene) ctx.changeNeed('hygiene', prize.hygiene, spot.title);
  if (prize.calm) ctx.changeNeed('calm', prize.calm * fresh, spot.title);
  if (prize.skill && prize.gain) ctx.changeSkill(prize.skill, prize.gain * fresh);
  if (prize.fighting) {
    player.fighting = clamp(player.fighting + prize.fighting * fresh, 0, 100);
  }
  if (prize.name) changeReputation(state, prize.name * fresh);
  const best = player.lastDone[`best_${spot.id}`] ?? -1;
  if (score > best) player.lastDone[`best_${spot.id}`] = score;
  state.events.lastOutcome = {
    eventId: `spot_${spot.id}`,
    choice: spot.title,
    text: `${prize.text}${won > 0 ? ` You win ${formatMoney(won)}.` : ''}`,
  };
}

export const spotSystem: GameSystem = {
  id: 'spots',

  getActions(state, ctx) {
    const spot = spotAt(ctx, state.player.place);
    if (!spot) return [];
    return [
      option(
        { type: 'play_spot', spot: spot.id, score: 0 },
        spot.title,
        'spot',
        check(state, spot),
        spot.blurb,
      ),
    ];
  },

  handleAction(state, action, ctx) {
    if (action.type !== 'play_spot') return false;
    const spot = ctx.data.spots.find((one) => one.id === action.spot);
    if (!spot) return true;
    const result = check(state, spot);
    if (result.blocked !== null) return true;
    if (result.cost > 0) ctx.changeMoney(-result.cost, spot.title);
    state.player.lastDone[`spot_${spot.id}`] = dayOf(state.hour);
    // Hands decide the games of skill. Games of luck are decided here, by the seed of the run.
    const score =
      spot.kind === 'luck'
        ? ctx.rng.weighted([0, 1, 2, 3], (n) => LUCK[n]!)
        : clamp(Math.floor(Number.isFinite(action.score) ? action.score : 0), 0, 3);
    pay(state, ctx, spot, score);
    if (result.hours > 0) {
      ctx.startActivity({
        type: 'errand',
        ref: 'spot',
        label: spot.title,
        hoursLeft: result.hours,
      });
    }
    return true;
  },
};
