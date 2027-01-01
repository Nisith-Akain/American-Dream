/** For those with money: stores to buy and run, and what can be paid for to change the city. */
import type { Project, Store } from '../data/schemas/index.ts';
import { formatMoney, netWorth, storesValue } from '../sim/core/prices.ts';
import { liquid, ownsStores } from '../sim/core/status.ts';
import type { ActionOption, GameState, PayLevel, PriceLevel } from '../sim/core/types.ts';
import {
  canOwn,
  expectedProfit,
  influenceOf,
  standingGoal,
  storePrice,
  weeklyProfit,
  type Influence,
} from '../sim/economy/empireSystem.ts';
import { h, refill } from './dom.ts';
import { actionButton, meter } from './parts.ts';
import type { Screen } from './screens.ts';
import type { Session } from './session.ts';
import type { Action } from '../sim/core/types.ts';

const PHASE_WORDS = {
  boom: 'Booming. Stores cost more, and earn more.',
  normal: 'Steady.',
  slowdown: 'Slowing down. Stores are a little cheaper.',
  recession: 'In recession. Stores are a quarter off, if you can carry the bad weeks.',
} as const;

/** Rounded, since nobody can promise a week to the cent. */
const about = (cents: number): string => formatMoney(Math.round(cents / 1000) * 1000);
const signed = (share: number): string =>
  `${share > 0 ? '+' : ''}${(share * 100).toFixed(Math.abs(share) < 0.1 ? 1 : 0)}%`;

const moodWords = ({ cyclical }: Store): string =>
  cyclical < 0
    ? 'Earns more in bad times.'
    : cyclical < 0.25
      ? 'Steady in good times and bad.'
      : cyclical < 0.6
        ? 'Feels a bad year.'
        : 'Loves a boom, bleeds in a recession.';

/** What a project or a push does, in words. */
function effectWords({ prices = 0, wages = 0, rents = 0, confidence = 0 }: Partial<Influence>) {
  const a = (name: string, share: number): string | null =>
    share === 0 ? null : `${name} ${signed(share)} a month`;
  return [
    confidence === 0
      ? null
      : confidence > 0
        ? 'helps the economy, and hiring'
        : 'pushes towards a slump',
    a('rents', rents),
    a('wages', wages),
    a('prices', prices),
  ]
    .filter((text) => text !== null)
    .join(', ');
}
const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

export function storesScreen(
  session: Session,
  act: (action: Action) => void,
  /** The store the player is standing in, shown open. */
  wanted: string | null = null,
): Screen {
  const el = h('div', { class: 'screen stores' });
  let unfold = wanted;

  function choice<T extends string>(
    key: string,
    label: string,
    value: T,
    names: Record<T, string>,
    pick: (value: T) => void,
  ): HTMLElement {
    return h(
      'div',
      { class: 'store-choice', role: 'group', 'aria-label': label },
      h('span', null, label),
      ...(Object.entries(names) as [T, string][]).map(([id, name]) =>
        h(
          'button',
          {
            type: 'button',
            class: 'place',
            'data-key': `${key}-${id}`,
            'aria-pressed': id === value ? 'true' : 'false',
            onClick: () => pick(id),
          },
          name,
        ),
      ),
    );
  }

  function ownStore(def: Store, options: ActionOption[], open: boolean): HTMLElement {
    const state = session.state as GameState;
    const { data } = session;
    const store = state.player.stores[def.id]!;
    const week = weeklyProfit(state, data, def, store) * (1 - data.balance.empire.tax);
    const heading = standingGoal(state, data, store);
    const loan = state.finance.debts.find((d) => d.store === def.id);
    const set = (change: { price?: PriceLevel; pay?: PayLevel }): void =>
      act({
        ...{ type: 'set_store', store: def.id, price: store.price, pay: store.pay },
        ...change,
      });
    const button = (type: 'renovate_store' | 'sell_store'): HTMLElement | null => {
      const option = options.find((o) => o.action.type === type && o.action.store === def.id);
      return option ? actionButton(option, (picked) => act(picked.action)) : null;
    };
    return h(
      'details',
      { class: 'listing', open, 'data-key': `own-${def.id}` },
      h(
        'summary',
        null,
        h('strong', null, def.name),
        ` ${store.lastProfit === 0 ? 'no full week yet' : `${formatMoney(store.lastProfit)} last week`}`,
      ),
      h(
        'p',
        null,
        `Worth ${formatMoney(store.value)}. An ordinary week now ${week < 0 ? 'loses' : 'brings'} about ${about(Math.abs(week))} after tax.`,
        loan
          ? ` You owe the bank ${formatMoney(loan.balance)}, and pay ${formatMoney(loan.minPayment)} a month.`
          : '',
      ),
      meter('Standing', store.standing),
      h(
        'p',
        { class: 'panel-note' },
        Math.abs(heading - store.standing) < 3
          ? 'What customers and staff think of it. It brings people in.'
          : `What customers and staff think of it. Run like this, it ${heading > store.standing ? 'climbs' : 'falls'} to about ${Math.round(heading)}.`,
      ),
      choice(
        `price-${def.id}`,
        'Prices',
        store.price,
        { low: 'Low', fair: 'Fair', high: 'High' },
        (price) => set({ price }),
      ),
      choice(`pay-${def.id}`, 'Pay', store.pay, { low: 'Low', fair: 'Fair', good: 'Good' }, (pay) =>
        set({ pay }),
      ),
      h('div', { class: 'action-group' }, button('renovate_store')),
      h(
        'details',
        { class: 'listing', 'data-key': `sell-${def.id}` },
        h('summary', null, 'Sell this store'),
        button('sell_store'),
      ),
    );
  }

  function forSale(def: Store, options: ActionOption[], open: boolean): HTMLElement {
    const state = session.state as GameState;
    const { data } = session;
    const offers = options.filter(
      (o) => o.action.type === 'buy_store' && o.action.store === def.id,
    );
    const week = expectedProfit(state, data, def) * (1 - data.balance.empire.tax);
    return h(
      'details',
      { class: 'listing', open, 'data-key': `buy-${def.id}` },
      h(
        'summary',
        null,
        h('strong', null, def.name),
        ` ${formatMoney(storePrice(state, data, def))}, about ${about(week)} a week`,
      ),
      h('p', { class: 'panel-note' }, `${def.blurb} ${moodWords(def)}`),
      ...offers.map((offer) => actionButton(offer, (picked) => act(picked.action))),
    );
  }

  function cityCard(state: GameState): HTMLElement {
    const { economy } = state;
    const push = influenceOf(state, session.data);
    const words = effectWords(push);
    const line = (label: string, index: number): HTMLElement =>
      h('div', { class: 'row' }, h('dt', null, label), h('dd', null, signed(index - 1)));
    return h(
      'section',
      { class: 'city-economy' },
      h('p', null, h('strong', null, 'The city: '), PHASE_WORDS[economy.phase]),
      h('p', null, 'Since you arrived:'),
      h(
        'dl',
        { class: 'rows' },
        line('Prices', economy.priceIndex),
        line('Wages', economy.wageIndex),
        line('Rents', economy.rentIndex),
      ),
      h(
        'p',
        { class: 'your-push' },
        h('strong', null, 'Your doing: '),
        words === '' ? 'nothing yet.' : sentence(words),
      ),
    );
  }

  function project(def: Project, option: ActionOption): HTMLElement {
    const left = session.state.economy.projects[def.id];
    const name =
      def.reputation > 0 ? 'People will like you for it.' : 'People will hold it against you.';
    return h(
      'div',
      { class: `project ${left === undefined ? '' : 'running'}` },
      actionButton(
        left === undefined
          ? { ...option, hint: undefined }
          : {
              ...option,
              blockedReason: undefined,
              hint: `Running. ${left} ${left === 1 ? 'month' : 'months'} left.`,
            },
        (picked) => act(picked.action),
      ),
      h('p', null, def.blurb),
      h(
        'p',
        { class: 'panel-note' },
        `${sentence(effectWords(def.effects))} For ${def.months} months. ${name}`,
      ),
    );
  }

  const draw = (): void => {
    const { data } = session;
    const state = session.state as GameState;
    const options = session.engine.getActions().filter((o) => o.group === 'empire');
    const wealthy = canOwn(state, data);
    const mine = data.stores.filter((def) => state.player.stores[def.id]);
    const others = data.stores.filter((def) => !state.player.stores[def.id]);
    const unfolded = [...el.querySelectorAll<HTMLElement>('details[open]')].map(
      (d) => d.dataset['key'],
    );
    const isOpen = (key: string, id: string): boolean => unfold === id || unfolded.includes(key);
    const last = mine.reduce((sum, def) => sum + state.player.stores[def.id]!.lastProfit, 0);
    const needed = Math.round(data.balance.empire.unlock * 100 * state.economy.priceIndex);
    refill(
      el,
      wealthy
        ? h(
            'p',
            null,
            `You have ${formatMoney(liquid(state))} to spend.`,
            mine.length > 0 &&
              ` Your ${mine.length === 1 ? 'store is' : `${mine.length} stores are`} worth ${formatMoney(storesValue(state))}, and brought ${formatMoney(last)} last week.`,
          )
        : h(
            'p',
            null,
            `Owners will talk to you once you are worth ${about(needed)}. You are at ${formatMoney(netWorth(state))}. Until then, you can look.`,
          ),
      cityCard(state),
      mine.length > 0 && h('h3', null, 'Your stores'),
      mine.length > 0 &&
        h(
          'div',
          { class: 'action-group' },
          ...mine.map((def) =>
            ownStore(def, options, isOpen(`own-${def.id}`, def.id) || mine.length === 1),
          ),
        ),
      others.length > 0 && h('h3', null, 'For sale'),
      others.length > 0 &&
        h(
          'p',
          { class: 'panel-note' },
          'Somebody else runs it for you. You are paid every Monday. Sales go up and down, and a bad year can lose money.',
        ),
      h(
        'div',
        { class: 'action-group' },
        ...others.map((def) => forSale(def, options, isOpen(`buy-${def.id}`, def.id))),
      ),
      wealthy && h('h3', null, 'Shape the city'),
      wealthy &&
        h(
          'p',
          { class: 'panel-note' },
          `Changes what everyone earns and pays, you included. ${data.balance.empire.mostProjects} at a time.`,
        ),
      wealthy &&
        h(
          'div',
          { class: 'projects' },
          ...options.flatMap((option) => {
            const { action } = option;
            if (action.type !== 'fund_project') return [];
            return [
              project(
                data.projects.find((p) => p.id === action.project)!,
                option,
              ),
            ];
          }),
        ),
    );
    // Another draw must not fold open again what the player has closed since.
    for (const fold of el.querySelectorAll<HTMLDetailsElement>('details')) {
      if (unfolded.includes(fold.dataset['key'])) fold.open = true;
    }
    unfold = null;
  };
  draw();
  return { el, refresh: draw };
}

/** The button in the side panel: the store the player stands in, or all of them. */
export function storeEntry(
  session: Session,
  place: string | null,
): { label: string; note: string; store: string | null } | null {
  const state = session.state as GameState;
  if (!canOwn(state, session.data)) return null;
  const def = session.data.stores.find((one) => one.place === place);
  if (def && state.player.stores[def.id]) {
    return { label: 'Run your store', note: 'Prices, pay and how it is doing.', store: def.id };
  }
  if (def) {
    const price = formatMoney(storePrice(state, session.data, def));
    return { label: 'Buy this store', note: `${price}, or 30% of it now.`, store: def.id };
  }
  if (state.mode === 'day') return null;
  return {
    label: ownsStores(state) ? 'Your stores and the city' : 'Buy a store',
    note: 'Run stores, and change the city’s economy.',
    store: null,
  };
}
