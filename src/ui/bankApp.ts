/** The banking app on the player's phone: accounts, investing, debts, and what came and went. */
import { dayOf } from '../sim/core/clock.ts';
import type { Check } from '../sim/core/options.ts';
import { housingName } from '../sim/core/context.ts';
import { housingRank } from '../sim/core/status.ts';
import { fundValue, stockValue, totalDebt } from '../sim/core/prices.ts';
import type { Action, Cents, GameState } from '../sim/core/types.ts';
import { checkCreditAction } from '../sim/economy/creditSystem.ts';
import { checkTrade, holdingValue } from '../sim/economy/stockSystem.ts';
import { readAmount } from './amount.ts';
import { h, refill } from './dom.ts';
import { leaveButton, leaveHomeLabel } from './leaving.ts';
import { capital, when } from './parts.ts';
import { percent, priceLine, type Screen } from './screens.ts';
import type { Session } from './session.ts';

const TABS = { accounts: 'Accounts', invest: 'Invest', debts: 'Debts', activity: 'Activity' };
type Tab = keyof typeof TABS;

export interface BankOptions {
  act(action: Action): void;
  /** Closes the app and walks there. */
  goToBank(): void;
}
interface Move {
  key: string;
  /** What the button says. */
  verb: string;
  /** Said to people who cannot see which row the button is in. */
  what: string;
  most: Cents;
  make(amount: Cents): Action;
  done(amount: string): string;
}

/** To the cent, whatever the sum: this is a bank. */
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const exact = (cents: Cents): string => dollars.format(cents / 100);

export function bankApp(session: Session, { act, goToBank }: BankOptions): Screen {
  let tab: Tab = 'accounts';
  /** What is typed stays while the clock runs and the rest is drawn again. */
  const typed = new Map<string, string>();
  const said = new Map<string, { text: string; bad: boolean }>();
  const open = new Set<string>();
  const el = h('div', { class: 'screen bank' });

  const check = (action: Action): Check | null => {
    const state = session.state as GameState;
    return action.type === 'buy_stock' || action.type === 'sell_stock'
      ? checkTrade(state, session.ctx, action)
      : checkCreditAction(state, action, session.ctx);
  };

  function mover({ key, verb, what, most, make, done }: Move): HTMLElement {
    const input = h('input', {
      ...{ type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '$0' },
      ...{ 'aria-label': `${what}: how much`, 'data-key': `sum-${key}` },
      onInput: () => typed.set(key, input.value),
    });
    input.value = typed.get(key) ?? '';
    const note = said.get(key);
    const submit = (event: Event): void => {
      event.preventDefault();
      const amount = readAmount(input.value);
      if (amount === null) said.set(key, { text: 'Type a sum, such as 50.', bad: true });
      else {
        const action = make(amount);
        const blocked = check(action)?.blocked ?? null;
        if (blocked !== null) said.set(key, { text: `${blocked}.`, bad: true });
        else {
          typed.delete(key);
          said.clear();
          said.set(key, { text: done(exact(amount)), bad: false });
          act(action);
        }
      }
      draw();
    };
    return h(
      'form',
      { class: 'bank-move', onSubmit: submit },
      input,
      h(
        'button',
        {
          ...{ type: 'button', class: 'plain', 'data-key': `all-${key}` },
          'aria-label': `${what}: all of it, ${exact(most)}`,
          disabled: most <= 0,
          onClick: () => {
            typed.set(key, (most / 100).toFixed(2));
            draw();
          },
        },
        'All',
      ),
      h(
        'button',
        {
          ...{ type: 'submit', class: 'secondary', 'data-key': `do-${key}`, 'aria-label': what },
          disabled: most <= 0,
        },
        verb,
      ),
      note && h('p', { class: note.bad ? 'bank-bad' : 'bank-good', role: 'status' }, note.text),
    );
  }
  const card = (
    title: string,
    amount: Cents,
    note: string | null,
    ...inside: (Node | false)[]
  ): HTMLElement =>
    h(
      'section',
      { class: 'bank-card' },
      h('h3', null, title),
      h('strong', { class: 'bank-sum' }, exact(amount)),
      note !== null && h('p', { class: 'panel-note' }, note),
      ...inside,
    );

  function accounts(state: GameState): HTMLElement[] {
    const { finance } = state;
    const { credit } = session.data.national;
    const funds = finance.cash + finance.bank;
    return [
      card(
        'Checking',
        finance.bank,
        'Pays your bills by itself. Nobody can take it from you at night.',
        mover({
          ...{ key: 'withdraw', verb: 'Take out', what: 'Take out cash', most: finance.bank },
          make: (amount) => ({ type: 'withdraw', amount }),
          done: (sum) => `${sum} is in your pocket.`,
        }),
      ),
      card(
        'Cash on you',
        finance.cash,
        null,
        mover({
          ...{ key: 'deposit', verb: 'Deposit', what: 'Deposit cash', most: finance.cash },
          make: (amount) => ({ type: 'deposit', amount }),
          done: (sum) => `${sum} is in your account.`,
        }),
      ),
      card(
        'Savings',
        finance.savings,
        `${credit.savingsApy.value}% a year. Safe, and slow.`,
        mover({
          ...{ key: 'save', verb: 'Save', what: 'Move to savings', most: funds },
          make: (amount) => ({ type: 'save', amount }),
          done: (sum) => `${sum} moved to savings.`,
        }),
        finance.savings > 0 &&
          mover({
            ...{ key: 'unsave', verb: 'Take back', what: 'Take out of savings' },
            most: finance.savings,
            make: (amount) => ({ type: 'save', amount: -amount }),
            done: (sum) => `${sum} is back in your account.`,
          }),
      ),
    ];
  }

  function invest(state: GameState): HTMLElement[] {
    const { finance, economy } = state;
    const { data } = session;
    const funds = finance.cash + finance.bank;
    const fund = fundValue(state);
    const normal = data.balance.economy.fundReturn;
    const stocks = [...data.stocks].sort(
      (a, b) => holdingValue(state, b.id) - holdingValue(state, a.id) || (a.name < b.name ? -1 : 1),
    );
    return [
      h(
        'p',
        { class: 'bank-ready' },
        h('strong', null, exact(funds)),
        ' ready to invest. You have ',
        h('strong', null, exact(fund + stockValue(state))),
        ' in the market.',
      ),
      card(
        'Index fund',
        fund,
        `A little of every company. About ${normal.normal}% a year in normal times, ${normal.recession}% in a recession. Last month: ${percent(economy.lastFundReturn)}.`,
        mover({
          ...{ key: 'invest', verb: 'Invest', what: 'Invest in the index fund', most: funds },
          make: (amount) => ({ type: 'invest', amount }),
          done: (sum) => `${sum} is in the fund.`,
        }),
        fund > 0 &&
          mover({
            ...{ key: 'divest', verb: 'Sell', what: 'Sell some of the index fund', most: fund },
            make: (amount) => ({ type: 'divest', amount }),
            done: (sum) => `Sold for ${sum}.`,
          }),
      ),
      h('h3', null, 'Companies'),
      h(
        'p',
        { class: 'panel-note' },
        'One company can double, or fail and take everything you put in.',
      ),
      ...stocks.map((def) => {
        const { price, history } = economy.stocks[def.id]!;
        const month = price / history[Math.max(0, history.length - 22)]! - 1;
        const owned = finance.stocks[def.id];
        const value = holdingValue(state, def.id);
        return h(
          'details',
          {
            class: 'listing bank-stock',
            open: open.has(def.id),
            onToggle: (event: Event) => {
              if ((event.target as HTMLDetailsElement).open) open.add(def.id);
              else open.delete(def.id);
            },
          },
          h(
            'summary',
            { 'data-key': `stock-${def.id}` },
            h('strong', null, def.name),
            h('span', null, price > 0 ? exact(price) : 'Failed'),
            h(
              'span',
              { class: month < 0 ? 'bank-down' : 'bank-up' },
              price > 0 ? `${percent(month)} in a month` : 'Worth nothing',
            ),
            owned && h('span', { class: 'bank-own' }, `You own ${exact(value)}`),
          ),
          h(
            'p',
            { class: 'panel-note' },
            `${def.sector}. ${def.blurb} ${
              def.dividend > 0
                ? `Pays about ${(def.dividend * 100).toFixed(1)}% a year.`
                : 'Pays no dividend.'
            }`,
          ),
          priceLine(history),
          owned &&
            h(
              'p',
              { class: 'panel-note' },
              `You put in ${exact(owned.paid)}. ${value >= owned.paid ? 'Up' : 'Down'} ${exact(Math.abs(value - owned.paid))}.`,
            ),
          price > 0 &&
            mover({
              ...{ key: `buy-${def.id}`, verb: 'Buy', what: `Buy ${def.name}`, most: funds },
              make: (amount) => ({ type: 'buy_stock', stock: def.id, amount }),
              done: (sum) => `Bought for ${sum}.`,
            }),
          value > 0 &&
            mover({
              ...{ key: `sell-${def.id}`, verb: 'Sell', what: `Sell ${def.name}`, most: value },
              make: (amount) => ({ type: 'sell_stock', stock: def.id, amount }),
              done: (sum) => `Sold for ${sum}.`,
            }),
        );
      }),
    ];
  }

  function debts(state: GameState): HTMLElement[] {
    const { finance } = state;
    const { housing } = state.player;
    const home =
      housingRank(housing.id) >= 2 &&
      housing.rent > 0 &&
      card(
        capital(housingName(housing.id)),
        housing.rent,
        `${housing.id === 'owned' ? 'Upkeep, on top of any mortgage.' : 'Rent.'} Every ${housing.periodDays} days, next ${when(housing.nextDueHour)}.${housing.owed > 0 ? ` You are ${exact(housing.owed)} behind.` : ''}`,
        leaveButton(state, { type: 'move_out' }, leaveHomeLabel(state), 'your home', act),
      );
    const first = home ? [home] : [];
    if (finance.debts.length === 0) return [...first, h('p', null, 'You owe nobody anything.')];
    const owed = finance.debts.map((debt) =>
      card(
        debt.label,
        debt.balance,
        `${debt.apr > 0 ? `${debt.apr}% a year` : 'No interest'}. ${exact(debt.minPayment)} due ${when(debt.nextDueHour)}.${debt.missed > 0 ? ` Missed ${debt.missed}.` : ''}`,
        mover({
          ...{ key: `pay-${debt.id}`, verb: 'Pay', what: `Pay ${debt.label}` },
          most: Math.min(debt.balance, finance.cash + finance.bank),
          make: (amount) => ({
            ...{ type: 'repay', debtId: debt.id, amount: Math.min(amount, debt.balance) },
          }),
          done: (sum) => `Paid ${sum}.`,
        }),
      ),
    );
    return [...first, ...owed];
  }

  function activity({ finance }: GameState): HTMLElement[] {
    const entries = finance.ledger.slice(-60).reverse();
    if (entries.length === 0) return [h('p', null, 'No money has moved yet.')];
    return [
      h(
        'ul',
        { class: 'bank-moves' },
        ...entries.map(({ hour, reason, amount }) =>
          h(
            'li',
            null,
            h('span', null, reason, h('small', null, `Day ${dayOf(hour) + 1}`)),
            h(
              'strong',
              { class: amount < 0 ? 'bank-down' : 'bank-up' },
              `${amount > 0 ? '+' : ''}${exact(amount)}`,
            ),
          ),
        ),
      ),
    ];
  }

  function draw(): void {
    const state = session.state as GameState;
    const { finance, player } = state;
    if (!finance.hasBank) {
      const ready = player.items.includes('id_card');
      refill(
        el,
        h('p', null, 'You have no account yet, so there is nothing to see here.'),
        h(
          'p',
          { class: 'panel-note' },
          ready
            ? 'The bank opens one for free, from 9 am to 5 pm. You have your ID.'
            : 'The bank opens one for free, from 9 am to 5 pm. You need a state ID first: county services makes them.',
        ),
        h(
          'button',
          { type: 'button', class: 'primary', 'data-key': 'go', onClick: goToBank },
          'Walk to the bank',
        ),
      );
      return;
    }
    const total = finance.cash + finance.bank + finance.savings;
    const invested = fundValue(state) + stockValue(state);
    const owed = totalDebt(state);
    refill(
      el,
      h(
        'div',
        { class: 'bank-top' },
        h('span', null, 'Your money'),
        h('strong', null, exact(total + invested)),
        h('span', null, `${exact(invested)} invested${owed > 0 ? `, ${exact(owed)} owed` : ''}`),
      ),
      h(
        'div',
        { class: 'bank-tabs', role: 'group', 'aria-label': 'Banking app' },
        ...(Object.keys(TABS) as Tab[]).map((one) =>
          h(
            'button',
            {
              ...{ type: 'button', 'aria-pressed': String(one === tab), 'data-key': `tab-${one}` },
              onClick: () => {
                tab = one;
                said.clear();
                draw();
              },
            },
            TABS[one],
          ),
        ),
      ),
      ...{ accounts, invest, debts, activity }[tab](state),
    );
  }
  draw();
  return { el, refresh: draw };
}
