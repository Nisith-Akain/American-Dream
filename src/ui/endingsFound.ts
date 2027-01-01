/** The endings found so far in this browser, over all runs, and how near this one was to another. */
import type { GameData } from '../data/schemas/index.ts';
import { netWorth, formatMoney } from '../sim/core/prices.ts';
import { housingRank } from '../sim/core/status.ts';
import type { EndingId, GameState } from '../sim/core/types.ts';
import { ENDINGS } from '../sim/events/endings.ts';
import { h } from './dom.ts';

const ALL = Object.keys(ENDINGS) as EndingId[];

export function endingsList(found: readonly string[]): HTMLElement {
  const known = ALL.filter((id) => found.includes(id));
  return h(
    'details',
    { class: 'listing endings' },
    h('summary', null, h('strong', null, `You found ${known.length} of ${ALL.length} endings`)),
    h(
      'ul',
      null,
      ...ALL.map((id) => h('li', null, known.includes(id) ? ENDINGS[id].title : 'Not found yet')),
    ),
  );
}

/** One ending this life came close to, and what was missing. */
export function whatIf(state: Readonly<GameState>, data: GameData): string | null {
  const { ending } = state;
  if (!ending) return null;
  const { endings } = data.balance;
  const worth = netWorth(state as GameState);
  const need = (dollars: number): number => Math.round(dollars * 100 * state.economy.priceIndex);
  const short = (dollars: number): string => formatMoney(need(dollars) - worth);
  switch (ending.id) {
    case 'collapsed':
      return 'What if you had seen the clinic after the first collapse? Two in a month is what ended it.';
    case 'killed':
    case 'prison':
      return 'What if you had put your hands up a little earlier? Most charges end in days, not years.';
    case 'walked_away':
      return 'What if you had stayed? Most lives here turn around in the second month.';
    case 'rich_alone':
      return 'What if you had called somebody? One close friend turns this ending into Rich.';
    case 'rich':
      return 'What if nobody had been there to tell? There is another ending with the same number.';
    case 'comfortable':
      return `What if you had owned one more thing? Rich was ${short(endings.rich)} away.`;
    case 'stable':
      return `What if the money had worked as hard as you did? Comfortable was ${short(endings.comfortable)} away.`;
    default:
      return worth >= need(endings.stable) && housingRank(state.player.housing.id) < 5
        ? 'What if you had signed for a place of your own? You had the money to end Stable.'
        : `What if you had saved a little sooner? Stable was ${short(endings.stable)} and a studio away.`;
  }
}
