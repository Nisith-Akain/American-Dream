import type { Ctx } from './context.ts';
import type { GameState } from './types.ts';

/**
 * Ends ownership however it happened: the home is sold for a share of its value, the mortgage is
 * settled from that, and the player gets what is left. A shortfall stays as a debt.
 */
export function giveUpHome(state: GameState, ctx: Ctx, shareOfValue: number, reason: string): void {
  const { finance, player } = state;
  const mortgage = finance.debts.find((debt) => debt.kind === 'mortgage');
  const left = Math.round(player.housing.homeValue * shareOfValue) - (mortgage?.balance ?? 0);
  finance.debts = finance.debts.filter((debt) => debt !== mortgage);
  player.housing.homeValue = 0;
  ctx.setHousing('street');
  if (left >= 0) ctx.changeMoney(left, reason);
  else ctx.addDebt('bill', -left, 'Mortgage shortfall');
}
