import { HOURS_PER_DAY, hourOfDay } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { giveUpHome } from '../core/home.ts';
import { allow, block, option, type Check } from '../core/options.ts';
import { formatMoney, fundValue, toCents } from '../core/prices.ts';
import { monthlyIncome } from '../core/status.ts';
import type { Action, ActionOption, Cents, Debt, GameState } from '../core/types.ts';
import { seizeStore } from './empireSystem.ts';

const owedOn = (state: GameState, kind: Debt['kind']): Cents =>
  state.finance.debts.find((d) => d.kind === kind)?.balance ?? 0;

/** The most the player could borrow of each kind right now. */
export function borrowLimit(
  state: GameState,
  ctx: Ctx,
  kind: 'payday' | 'credit_card' | 'personal',
): Cents {
  const { credit } = ctx.data.balance;
  const income = monthlyIncome(state);
  const max = {
    payday: Math.min(toCents(credit.paydayMax), Math.max(10000, Math.round(income * 0.25))),
    credit_card: toCents(credit.cardLimit),
    personal: Math.min(toCents(credit.personalMax), income * 3),
  }[kind];
  return Math.max(0, max - owedOn(state, kind));
}

function borrowCheck(
  state: GameState,
  ctx: Ctx,
  kind: 'payday' | 'credit_card' | 'personal',
  amount: Cents,
): Check {
  const { player, finance } = state;
  const { credit } = ctx.data.balance;
  const place = kind === 'payday' ? 'loan_shop' : 'bank';
  if (player.place !== place)
    return block(kind === 'payday' ? 'Go to the loan shop' : 'Go to the bank');
  const hour = hourOfDay(state.hour);
  if (hour < 9 || hour >= 18) return block('Open 9 am to 6 pm');
  if (!player.items.includes('id_card')) return block('Needs an ID');
  if (kind === 'payday') {
    if (owedOn(state, 'payday') > 0) return block('Pay off the last one first');
  } else {
    if (!finance.hasBank) return block('Open an account first');
    const score = kind === 'credit_card' ? credit.cardMinScore : credit.personalMinScore;
    if (finance.credit < score) {
      return block(`Needs credit of ${score}. Yours is ${Math.round(finance.credit)}`);
    }
  }
  if (monthlyIncome(state) < 20000) return block('Needs some proof of income');
  const limit = borrowLimit(state, ctx, kind);
  if (amount <= 0 || amount > limit)
    return block(`The most they will lend is ${formatMoney(limit)}`);
  return allow();
}

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  const { player, finance } = state;
  switch (action.type) {
    case 'open_bank': {
      if (finance.hasBank) return block('You have an account', 1);
      if (player.place !== 'bank') return block('Go to the bank', 1);
      const hour = hourOfDay(state.hour);
      if (hour < 9 || hour >= 17) return block('Open 9 am to 5 pm', 1);
      return player.items.includes('id_card') ? allow(1) : block('Needs an ID', 1);
    }
    case 'deposit':
      if (!finance.hasBank) return block('Open an account first');
      return action.amount > 0 && action.amount <= finance.cash
        ? allow()
        : block('Not that much cash');
    case 'withdraw':
      return action.amount > 0 && action.amount <= finance.bank
        ? allow()
        : block('Not that much in the bank');
    case 'save':
      if (!finance.hasBank) return block('Open an account first');
      // A negative amount takes money back out of savings.
      if (action.amount < 0) {
        return -action.amount <= finance.savings ? allow() : block('Not that much saved');
      }
      return action.amount > 0 && action.amount <= ctx.funds()
        ? allow()
        : block('Not enough money');
    case 'invest':
      if (!finance.hasBank) return block('Open an account first');
      return action.amount > 0 && action.amount <= ctx.funds()
        ? allow()
        : block('Not enough money');
    case 'divest':
      return action.amount > 0 && action.amount <= fundValue(state)
        ? allow()
        : block('Not that much invested');
    case 'borrow':
      return borrowCheck(state, ctx, action.kind, action.amount);
    case 'repay': {
      const debt = finance.debts.find((d) => d.id === action.debtId);
      if (!debt) return block('No such debt');
      return action.amount > 0 && action.amount <= ctx.funds()
        ? allow()
        : block('Not enough money');
    }
    default:
      return null;
  }
}
export const checkCreditAction = check;

function settle(state: GameState, ctx: Ctx, debt: Debt): void {
  if (debt.balance > 0) return;
  state.finance.debts = state.finance.debts.filter((d) => d !== debt);
  ctx.notice('good', `Paid off: ${debt.label}.`);
  if (debt.kind === 'mortgage') ctx.moment('Paid off the house.', 90);
}

/** Collects a due payment, or records the miss. */
function collect(state: GameState, ctx: Ctx, debt: Debt): void {
  const { finance } = state;
  const { credit } = ctx.data.balance;
  if (debt.kind === 'payday') {
    if (ctx.funds() >= debt.balance) {
      const paid = debt.balance;
      debt.balance = 0;
      ctx.changeMoney(-paid, 'Payday loan repaid');
      settle(state, ctx, debt);
      return;
    }
    // Rolling it over adds another fee and pushes the date back.
    const fee = Math.round((debt.balance * ctx.data.national.credit.paydayFeePer100.value) / 100);
    debt.balance += fee;
    debt.minPayment = debt.balance;
    debt.nextDueHour += 14 * HOURS_PER_DAY;
    debt.missed++;
    ctx.changeCredit(credit.missed / 2, 'Payday loan rolled over');
    ctx.notice(
      'bad',
      `The payday loan rolled over with a ${formatMoney(fee)} fee. You owe ${formatMoney(debt.balance)}.`,
    );
    if (debt.missed === 3)
      ctx.moment(`Owed ${formatMoney(debt.balance)} on a payday loan that kept growing.`, 55);
    if (debt.missed >= 6) {
      debt.kind = 'bill';
      debt.label = 'Payday loan in collections';
      ctx.changeCredit(credit.missed * 2, 'Loan sent to collections');
    }
    return;
  }
  if (debt.kind !== 'mortgage' && debt.kind !== 'store') {
    debt.balance += Math.round((debt.balance * debt.apr) / 1200);
    debt.minPayment = Math.min(debt.balance, Math.max(2500, Math.round(debt.balance * 0.04)));
  } else debt.balance += Math.round((debt.balance * debt.apr) / 1200);
  const due = Math.min(debt.balance, debt.minPayment);
  debt.nextDueHour += 30 * HOURS_PER_DAY;
  if (ctx.funds() + finance.savings >= due) {
    ctx.changeMoney(-due, `${debt.label} payment`);
    debt.balance -= due;
    debt.missed = 0;
    ctx.changeCredit(
      debt.kind === 'bill' || debt.kind === 'medical' ? 1 : credit.onTime,
      'Payment on time',
    );
    settle(state, ctx, debt);
    return;
  }
  debt.missed++;
  ctx.changeCredit(debt.kind === 'medical' ? credit.missed / 2 : credit.missed, 'Missed payment');
  ctx.notice('bad', `Missed a payment of ${formatMoney(due)}: ${debt.label}.`);
  if (debt.kind === 'store' && debt.store !== undefined) {
    if (debt.missed >= 4) seizeStore(state, ctx, debt.store);
    else
      ctx.notice(
        'bad',
        `After four missed payments the bank takes the store. That was ${debt.missed}.`,
      );
  }
  if (debt.kind === 'mortgage') {
    ctx.crisis('you missed a mortgage payment');
    if (debt.missed >= 4) foreclose(state, ctx);
    else
      ctx.notice(
        'bad',
        `After four missed payments the bank takes the house. That was ${debt.missed}.`,
      );
  }
}

function foreclose(state: GameState, ctx: Ctx): void {
  giveUpHome(state, ctx, 0.8, 'Left over from the foreclosure');
  ctx.changeCredit(ctx.data.balance.credit.eviction * 1.3, 'Foreclosure');
  ctx.moment('Lost the house to the bank.', 88);
  ctx.crisis('the bank took the house');
}

/** A handy sum to move at once: $1,000, or a round tenth of something large. */
const portion = (whole: Cents): Cents =>
  whole <= 2_500_000 ? 100_000 : 10 ** Math.floor(Math.log10(whole) - 0.3);

/** Bank, savings, the index fund and every kind of debt. */
export const creditSystem: GameSystem = {
  id: 'credit',

  onHour(state, ctx) {
    const { debts } = state.finance;
    for (let i = 0; i < debts.length; i++) {
      const debt = debts[i]!;
      if (state.hour >= debt.nextDueHour) {
        collect(state, ctx, debt);
        return; // At most one collection an hour, since collecting edits the list.
      }
    }
  },

  onMonth(state, ctx) {
    const { finance } = state;
    if (finance.savings > 0) {
      const interest = Math.round(
        (finance.savings * ctx.data.national.credit.savingsApy.value) / 1200,
      );
      if (interest > 0) {
        finance.savings += interest;
        finance.ledger.push({
          hour: state.hour,
          amount: interest,
          reason: 'Savings interest',
          balance: ctx.funds() + finance.savings,
        });
      }
    }
  },

  onActivityEnd(state, activity, ctx) {
    if (activity.type !== 'errand' || activity.ref !== 'open_bank') return;
    const { finance } = state;
    finance.hasBank = true;
    finance.bank += finance.cash;
    finance.cash = 0;
    ctx.changeCredit(10, 'Opened an account');
    ctx.notice(
      'good',
      'You have a bank account. Your cash is in it, where no one can take it at night.',
    );
  },

  getActions(state, ctx) {
    const options: ActionOption[] = [];
    const { finance, player } = state;
    const add = (
      action: Action,
      label: string,
      group: ActionOption['group'],
      hint?: string,
    ): void => {
      options.push(option(action, label, group, check(state, action, ctx)!, hint));
    };
    const { credit } = ctx.data.national;
    if (player.place === 'bank') {
      if (!finance.hasBank) {
        add(
          { type: 'open_bank' },
          'Open a bank account',
          'place',
          'Free. Needs an ID. Money in it cannot be stolen.',
        );
      }
      for (const kind of ['credit_card', 'personal'] as const) {
        const amount = Math.max(10000, Math.min(100000, borrowLimit(state, ctx, kind)));
        const apr =
          kind === 'credit_card' ? credit.creditCardApr.value : credit.personalLoanApr.value;
        add(
          { type: 'borrow', kind, amount },
          `${kind === 'credit_card' ? 'Take a cash advance' : 'Take a personal loan'} (${formatMoney(amount)})`,
          'place',
          `${apr}% a year.`,
        );
      }
    }
    if (player.place === 'loan_shop') {
      for (const dollars of [100, 300, 500]) {
        const fee = (dollars * credit.paydayFeePer100.value) / 100;
        add(
          { type: 'borrow', kind: 'payday', amount: dollars * 100 },
          `Payday loan of $${dollars}`,
          'place',
          `Pay back $${dollars + fee} in two weeks, or the fee is charged again.`,
        );
      }
    }
    if (finance.hasBank && finance.cash >= 100) {
      add({ type: 'deposit', amount: finance.cash }, 'Deposit all your cash', 'money');
    }
    const money = ctx.funds();
    if (finance.hasBank) {
      // Someone with a lot to move should not have to press a button a hundred times.
      const sums = money >= 2_500_000 ? [1000, 10_000, 100_000] : [100, 1000];
      for (const dollars of sums) {
        if (money >= dollars * 100) {
          add(
            { type: 'save', amount: dollars * 100 },
            `Move ${formatMoney(dollars * 100)} to savings`,
            'money',
            `${credit.savingsApy.value}% a year. Safe.`,
          );
          add(
            { type: 'invest', amount: dollars * 100 },
            `Put ${formatMoney(dollars * 100)} in the index fund`,
            'money',
            'Grows with the economy. Falls with it too.',
          );
        }
      }
      if (finance.savings > 0) {
        add(
          { type: 'save', amount: -Math.min(finance.savings, portion(finance.savings)) },
          `Take ${formatMoney(Math.min(finance.savings, portion(finance.savings)))} out of savings`,
          'money',
        );
      }
      const invested = fundValue(state);
      if (invested > 0) {
        const part = Math.min(invested, portion(invested));
        add({ type: 'divest', amount: part }, `Sell ${formatMoney(part)} of the fund`, 'money');
      }
    }
    for (const debt of finance.debts) {
      const amount = Math.min(debt.balance, money);
      if (amount > 0) {
        add(
          { type: 'repay', debtId: debt.id, amount },
          amount === debt.balance
            ? `Pay off: ${debt.label}`
            : `Pay ${formatMoney(amount)} toward: ${debt.label}`,
          'money',
          `${formatMoney(debt.balance)} owed at ${debt.apr}%.`,
        );
      }
    }
    return options;
  },

  handleAction(state, action, ctx) {
    const result = check(state, action, ctx);
    if (!result) return false;
    if (result.blocked !== null) return true;
    const { finance } = state;
    switch (action.type) {
      case 'open_bank':
        ctx.startActivity({
          type: 'errand',
          ref: 'open_bank',
          label: 'Signing forms',
          hoursLeft: 1,
        });
        break;
      case 'deposit':
        finance.cash -= action.amount;
        finance.bank += action.amount;
        break;
      case 'withdraw':
        finance.bank -= action.amount;
        finance.cash += action.amount;
        break;
      case 'save':
        // Moving your own money around is not a gain or a loss, so it stays out of the ledger.
        if (action.amount > 0) {
          const fromCash = Math.min(finance.cash, action.amount);
          finance.cash -= fromCash;
          finance.bank -= action.amount - fromCash;
        } else finance.bank -= action.amount;
        finance.savings += action.amount;
        break;
      case 'invest':
        ctx.changeMoney(-action.amount, 'Bought index fund shares');
        finance.fundShares += action.amount / state.economy.fundPrice;
        break;
      case 'divest':
        finance.fundShares = Math.max(
          0,
          finance.fundShares - action.amount / state.economy.fundPrice,
        );
        if (fundValue(state) < 5) finance.fundShares = 0;
        ctx.changeMoney(action.amount, 'Sold index fund shares');
        break;
      case 'borrow': {
        const fee =
          action.kind === 'payday'
            ? Math.round((action.amount * ctx.data.national.credit.paydayFeePer100.value) / 100)
            : 0;
        const label = {
          payday: 'Payday loan',
          credit_card: 'Credit card',
          personal: 'Personal loan',
        }[action.kind];
        ctx.addDebt(action.kind, action.amount + fee, label);
        ctx.changeMoney(action.amount, label);
        break;
      }
      case 'repay': {
        const debt = finance.debts.find((d) => d.id === action.debtId)!;
        const amount = Math.min(action.amount, debt.balance);
        ctx.changeMoney(-amount, `Paid toward ${debt.label.toLowerCase()}`);
        debt.balance -= amount;
        debt.minPayment = Math.min(debt.minPayment, debt.balance);
        settle(state, ctx, debt);
        break;
      }
    }
    return true;
  },
};
