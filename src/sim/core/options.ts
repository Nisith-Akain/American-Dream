import type { Action, ActionOption, Cents, GameState } from './types.ts';

/** The outcome of checking whether an action is possible right now. */
export interface Check {
  hours: number;
  cost: Cents;
  blocked: string | null;
}

export const allow = (hours = 0, cost: Cents = 0): Check => ({ hours, cost, blocked: null });
export const block = (reason: string, hours = 0, cost: Cents = 0): Check => ({
  hours,
  cost,
  blocked: reason,
});

/** Blocks when the player cannot pay up front. */
export const payable = (state: GameState, hours: number, cost: Cents): Check =>
  state.finance.cash + state.finance.bank + state.finance.savings >= cost
    ? allow(hours, cost)
    : block('Not enough money', hours, cost);

export function option(
  action: Action,
  label: string,
  group: ActionOption['group'],
  check: Check,
  hint?: string,
): ActionOption {
  const result: ActionOption = {
    action,
    label,
    hours: check.hours,
    cost: check.cost,
    enabled: check.blocked === null,
    group,
  };
  if (check.blocked !== null) result.blockedReason = check.blocked;
  if (hint !== undefined) result.hint = hint;
  return result;
}
