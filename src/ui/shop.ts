/** The shelves of a shop, one aisle at a time. */
import { ownsHere } from '../sim/economy/empireSystem.ts';
import { DEAL, dealAt } from '../sim/life/shopSystem.ts';
import { AISLES } from '../data/schemas/index.ts';
import { formatMoney } from '../sim/core/prices.ts';
import type { Action, GameState } from '../sim/core/types.ts';
import { h, refill } from './dom.ts';
import { actionButton } from './parts.ts';
import type { Screen } from './screens.ts';
import type { Session } from './session.ts';

type Aisle = (typeof AISLES)[number];
const NAMES: Record<Aisle, string> = {
  snacks: 'Food and drink',
  care: 'Care',
  clothes: 'Clothes',
  electronics: 'Electronics',
  home: 'Home',
  gifts: 'Gifts',
  hobby: 'Hobbies',
  sport: 'Sport',
  jewelry: 'Jewelry',
  travel: 'Travel',
  tickets: 'Tickets',
};

export function shopScreen(
  session: Session,
  act: (action: Action) => void,
  /** Something the player came for, whose shelf is shown first. */
  wanted: string | null = null,
): Screen {
  const el = h('div', { class: 'screen' });
  let aisle: Aisle | null = session.data.goods.find((g) => g.id === wanted)?.aisle ?? null;
  const draw = (): void => {
    const { state, data } = session;
    const shelves = session.engine.getActions().flatMap((option) => {
      const { action } = option;
      if (action.type !== 'buy' && action.type !== 'sell_thing') return [];
      const good = data.goods.find((g) => g.id === action.good)!;
      return [{ option, good }];
    });
    const aisles = AISLES.filter((name) => shelves.some(({ good }) => good.aisle === name));
    if (aisle === null || !aisles.includes(aisle)) {
      // Open where there is something to buy, if there is such an aisle.
      const open = shelves.filter(({ option }) => option.enabled).map(({ good }) => good.aisle);
      aisle = aisles.find((name) => open.includes(name)) ?? aisles[0] ?? null;
    }
    const { cash, bank, savings } = state.finance;
    // In a store of their own everything is cheaper than that.
    const deal = ownsHere(state as GameState, session.ctx)
      ? null
      : dealAt(state, session.ctx, state.player.place);
    refill(
      el,
      h('p', { class: 'panel-note' }, `You have ${formatMoney(cash + bank + savings)}.`),
      deal &&
        shelves.some(({ good, option }) => good.id === deal.id && option.action.type === 'buy') &&
        h(
          'button',
          {
            type: 'button',
            class: 'deal',
            onClick: () => {
              aisle = deal.aisle;
              draw();
            },
          },
          h('strong', null, `Today only: ${deal.name}`),
          ` ${Math.round((1 - DEAL) * 100)}% off`,
        ),
      aisles.length > 1 &&
        h(
          'div',
          { class: 'aisles', role: 'group', 'aria-label': 'Aisles' },
          ...aisles.map((name) =>
            h(
              'button',
              {
                type: 'button',
                class: 'place',
                'data-key': `aisle-${name}`,
                'aria-pressed': name === aisle ? 'true' : 'false',
                onClick: () => {
                  aisle = name;
                  draw();
                },
              },
              NAMES[name],
            ),
          ),
        ),
      aisle === null
        ? h('p', null, 'Nothing left to sell.')
        : h(
            'div',
            { class: 'shelf' },
            ...shelves
              .filter(({ good }) => good.aisle === aisle)
              .map(({ option, good }) => {
                const have = state.player.things[good.id] ?? 0;
                const note = option.action.type === 'buy' && have > 0 ? ` You have ${have}.` : '';
                return actionButton({ ...option, hint: `${option.hint ?? ''}${note}` }, (picked) =>
                  act(picked.action),
                );
              }),
          ),
    );
  };
  draw();
  return { el, refresh: draw };
}
