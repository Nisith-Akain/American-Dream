import type { Trip } from '../../data/schemas/index.ts';
import { dayOf, HOURS_PER_DAY, hourOfDay } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { block, option, payable, type Check } from '../core/options.ts';
import { partnerOf } from '../core/status.ts';
import type { GameState } from '../core/types.ts';

/** Days at work before an employer agrees to time off. */
const DAYS_BEFORE_LEAVE = 20;
/** A second trip within this many days is worth half as much. */
const NOVELTY_DAYS = 90;

export const tripDef = (ctx: Ctx, id: string): Trip | undefined =>
  ctx.data.trips.find((trip) => trip.id === id);

export function tripCheck(state: GameState, trip: Trip): Check {
  const { player } = state;
  const hours = trip.days * HOURS_PER_DAY;
  const cost = Math.round(trip.cost * 100 * state.economy.priceIndex);
  if (player.place !== 'airport') return block('Go to the airport', hours, cost);
  const hour = hourOfDay(state.hour);
  if (hour < 5 || hour >= 21) return block('Flights and coaches leave 5 am to 9 pm', hours, cost);
  if (!player.items.includes('id_card')) return block('You need an ID to travel', hours, cost);
  if (player.housing.eviction)
    return block('Your home is at risk. Deal with that first', hours, cost);
  if (player.job && player.job.daysWorked < DAYS_BEFORE_LEAVE) {
    const left = DAYS_BEFORE_LEAVE - player.job.daysWorked;
    return block(`Your boss wants ${left} more days of work before time off`, hours, cost);
  }
  return payable(state, hours, cost);
}

export const tripSystem: GameSystem = {
  id: 'trips',

  onActivityEnd(state, activity, ctx) {
    if (activity.type !== 'trip') return;
    const trip = tripDef(ctx, activity.ref);
    if (!trip) return;
    const { lastDone } = state.player;
    const today = dayOf(state.hour);
    const last = lastDone['trip'];
    const fresh = last === undefined || today - last >= NOVELTY_DAYS;
    lastDone['trip'] = today;
    ctx.changeNeed('calm', trip.calm * (fresh ? 1 : 0.5), trip.name);
    const partner = partnerOf(state);
    if (partner !== null) ctx.changeRelationship(partner, { affection: 8, mood: 10 });
    ctx.notice(
      'good',
      `Back from ${trip.name.replace(/^(A|The) /, (m) => m.toLowerCase())}. ${ctx.rng.pick(trip.stories)}`,
    );
    if (fresh) ctx.moment(`Took a trip: ${trip.moment}.`, 30 + trip.days * 2);
  },

  getActions(state, ctx) {
    if (state.player.place !== 'airport') return [];
    return ctx.data.trips.map((trip) =>
      option(
        { type: 'vacation', trip: trip.id },
        trip.name,
        'place',
        tripCheck(state, trip),
        `${trip.blurb}${state.player.job ? ' Unpaid time off.' : ''}`,
      ),
    );
  },

  handleAction(state, action, ctx) {
    if (action.type !== 'vacation') return false;
    const trip = tripDef(ctx, action.trip);
    if (!trip) return true;
    const result = tripCheck(state, trip);
    if (result.blocked !== null) return true;
    ctx.changeMoney(-result.cost, 'Vacation');
    // The boss agreed, so shifts missed while away are not held against anyone.
    state.player.lastDone['leave_until'] = dayOf(state.hour) + trip.days;
    ctx.startActivity({
      type: 'trip',
      ref: trip.id,
      label: trip.name,
      hoursLeft: result.hours,
    });
    return true;
  },
};
