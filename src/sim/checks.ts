import type { Ctx } from './core/context.ts';
import { block, type Check } from './core/options.ts';
import type { Action, GameState, PlaceId } from './core/types.ts';
import { checkCreditAction } from './economy/creditSystem.ts';
import { checkHousingAction } from './needs/housingSystem.ts';
import { checkNeedsAction } from './needs/needsSystem.ts';
import { checkTalk } from './npc/npcSystem.ts';
import { checkBusinessAction } from './work/businessSystem.ts';
import { checkWorkAction } from './work/workSystem.ts';

/** Whether an action would work right now, without listing every option. */
export function checkAction(state: GameState, action: Action, ctx: Ctx): Check {
  if (action.type === 'talk') return checkTalk(state, ctx, action.npc, action.topic);
  return (
    checkNeedsAction(state, action, ctx) ??
    checkHousingAction(state, action, ctx) ??
    checkWorkAction(state, action, ctx) ??
    checkBusinessAction(state, action, ctx) ??
    checkCreditAction(state, action, ctx) ??
    block('Not something you can plan')
  );
}

/**
 * The next step towards doing something at a place: the trip there, the thing itself, or null if
 * it would not work even on arrival.
 */
export function stepTowards(
  state: GameState,
  ctx: Ctx,
  place: PlaceId | null,
  action: Action,
): Action | null {
  const { player } = state;
  const here = player.place;
  if (place !== null) player.place = place;
  const { blocked } = checkAction(state, action, ctx);
  player.place = here;
  if (blocked !== null) return null;
  return place !== null && place !== here ? { type: 'travel', place } : action;
}
