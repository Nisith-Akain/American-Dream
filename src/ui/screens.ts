/** The windows opened from the menu. Each returns its contents and a way to refresh them. */
import { milestoneSection } from './milestones.ts';
import { ladderSection, moveSection, worthChart } from './wealth.ts';
import { dayOf } from '../sim/core/clock.ts';
import { housingName } from '../sim/core/context.ts';
import {
  carValue,
  formatMoney,
  fundValue,
  garageValue,
  netWorth,
  stockValue,
  storesValue,
  totalDebt,
} from '../sim/core/prices.ts';
import {
  housingRank,
  liquid,
  monthlyExpenses,
  monthlyIncome,
  reputationName,
} from '../sim/core/status.ts';
import { homeOffer, moveInCost } from '../sim/needs/housingSystem.ts';
import { holdingValue } from '../sim/economy/stockSystem.ts';
import { crimeName } from '../sim/life/law.ts';
import { personOf } from '../sim/life/residents.ts';
import { homeOfResident } from '../game/map.ts';
import type { Action, ActionOption, DownPayment, GameState } from '../sim/core/types.ts';
import { DOWN_PAYMENTS, SKILL_IDS } from '../sim/core/types.ts';
import { itemName } from '../sim/needs/needsSystem.ts';
import { homeAndWork, isLeaving } from './leaving.ts';
import { recentWords } from './people.ts';
import { h, refill } from './dom.ts';
import {
  actionButton,
  capital,
  meter,
  portrait,
  SKILL_NAMES,
  trustWords,
  when,
  bar,
} from './parts.ts';
import type { Session } from './session.ts';
import type { Settings } from './storage.ts';

type Act = (action: Action) => void;
export interface Screen {
  el: HTMLElement;
  refresh(): void;
}
const screen = (draw: (el: HTMLElement) => void): Screen => {
  const el = h('div', { class: 'screen' });
  draw(el);
  return { el, refresh: () => draw(el) };
};
const row = (label: string, value: string, note?: string): HTMLElement =>
  h(
    'div',
    { class: 'row' },
    h('dt', null, label),
    h('dd', null, value, note !== undefined && h('small', null, note)),
  );

export const percent = (share: number): string =>
  `${share >= 0 ? '+' : ''}${(share * 100).toFixed(1)}%`;

/** The last months of a share price as a line. */
export function priceLine(history: readonly number[]): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  const low = Math.min(...history);
  const span = Math.max(1, Math.max(...history) - low);
  const step = 120 / Math.max(1, history.length - 1);
  const points = history.map(
    (p, i) => `${(i * step).toFixed(1)},${(26 - ((p - low) / span) * 24).toFixed(1)}`,
  );
  svg.setAttribute('viewBox', '0 0 120 28');
  svg.setAttribute('class', 'price-line');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'none');
  line.setAttribute('points', points.join(' '));
  svg.append(line);
  return svg;
}

/** Every company, with its price, the player's shares and what can be done with them. */
function stockList(session: Session, options: ActionOption[], act: Act): HTMLElement {
  const { state, data } = session;
  const defs = [...data.stocks].sort(
    (a, b) => holdingValue(state, b.id) - holdingValue(state, a.id) || (a.name < b.name ? -1 : 1),
  );
  return h(
    'div',
    { class: 'action-group' },
    ...defs.map((def) => {
      const { price, history } = state.economy.stocks[def.id]!;
      const past = history[Math.max(0, history.length - 22)]!;
      const owned = state.finance.stocks[def.id];
      const value = holdingValue(state, def.id);
      const mine = options.filter((o) => 'stock' in o.action && o.action.stock === def.id);
      return h(
        'details',
        { class: 'listing', 'data-key': `stock-${def.id}` },
        h(
          'summary',
          null,
          h('strong', null, def.name),
          price > 0
            ? ` ${formatMoney(price)}, ${percent(price / past - 1)} in a month`
            : ' Failed. Worth nothing',
          owned && ` (you own ${formatMoney(value)})`,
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
            `You put in ${formatMoney(owned.paid)}. ${value >= owned.paid ? 'Up' : 'Down'} ${formatMoney(Math.abs(value - owned.paid))}.`,
          ),
        h(
          'div',
          { class: 'action-group two' },
          ...mine.map((o) => actionButton(o, (picked) => act(picked.action))),
        ),
        mine.length === 0 &&
          price > 0 &&
          h(
            'p',
            { class: 'panel-note' },
            state.finance.hasBank
              ? 'The smallest order is $100.'
              : 'You need a bank account to buy shares.',
          ),
      );
    }),
  );
}

/** The sums worth saving for, and how far along each is. */
function savingFor({ state: now, data, ctx }: Session): HTMLElement {
  const state = now as GameState;
  const have = liquid(state);
  const worth = netWorth(state);
  const cheapest = Math.min(
    ...data.homes.map(
      (home) => homeOffer(state, ctx, home, Math.min(...DOWN_PAYMENTS) as DownPayment).upFront,
    ),
  );
  const { endings } = data.balance;
  const target = (dollars: number): number => Math.round(dollars * 100 * state.economy.priceIndex);
  const goal = (label: string, at: number, of: number): HTMLElement =>
    h(
      'li',
      null,
      h('span', null, label),
      h('span', null, `${formatMoney(Math.max(0, Math.min(at, of)))} of ${formatMoney(of)}`),
      h('span', { class: 'need-track', 'aria-hidden': 'true' }, bar(Math.max(0, at) / of)),
    );
  return h(
    'section',
    { class: 'saving' },
    h('h3', null, 'Saving for'),
    h(
      'ul',
      null,
      housingRank(state.player.housing.id) < 4 &&
        goal('A room: first month and deposit', have, moveInCost(state, ctx, 'shared_room')),
      state.player.housing.id !== 'owned' &&
        goal('A house: the smallest down payment', have, cheapest),
      goal('End the five years Stable (net worth)', worth, target(endings.stable)),
      goal('Comfortable', worth, target(endings.comfortable)),
      goal('Rich, the top ending', worth, target(endings.rich)),
    ),
    h(
      'p',
      { class: 'panel-note' },
      'Wages alone rarely get there. Promotions, study, a business or shares are what close the gap.',
    ),
  );
}

export const moneyScreen = (session: Session, act: Act): Screen =>
  screen((el) => {
    const { state, data } = session;
    const { finance } = state;
    const pick = (option: ActionOption): void => act(option.action);
    const options = session.engine.getActions().filter((o) => o.group === 'money');
    const entries = finance.ledger.slice(-120).reverse();
    const stocks = session.engine.getActions().filter((o) => o.group === 'stock');
    const invested = stockValue(state);
    const stores = storesValue(state);
    const unfolded = [...el.querySelectorAll<HTMLElement>('details[open]')].map(
      (d) => d.dataset['key'],
    );
    refill(
      el,
      worthChart(state, data),
      moveSection(state, data),
      h(
        'dl',
        { class: 'rows' },
        row(
          'Cash',
          formatMoney(finance.cash),
          finance.hasBank ? undefined : 'Can be stolen while you sleep outside',
        ),
        finance.hasBank && row('Bank', formatMoney(finance.bank)),
        finance.savings > 0 && row('Savings', formatMoney(finance.savings)),
        row(
          'Rent',
          formatMoney(state.player.housing.rent),
          state.player.housing.rent > 0
            ? `Due ${when(state.player.housing.nextDueHour)}`
            : 'You are not paying rent',
        ),
        row('Earned, last 30 days', formatMoney(monthlyIncome(state))),
        row('A frugal month costs', formatMoney(monthlyExpenses(state, data))),
        finance.fundShares > 0 &&
          row(
            'Index fund',
            formatMoney(fundValue(state)),
            `Last month ${(state.economy.lastFundReturn * 100).toFixed(1)}%. In a year: about +${data.balance.economy.fundReturn.normal}% in normal times, ${data.balance.economy.fundReturn.recession}% in a recession`,
          ),
        invested > 0 && row('Stocks', formatMoney(invested)),
        stores > 0 &&
          row('Your stores', formatMoney(stores), 'Before what you still owe the bank on them'),
        totalDebt(state) > 0 && row('Debts', formatMoney(-totalDebt(state))),
        row('Net worth', formatMoney(netWorth(state)), 'What you own, less what you owe'),
        row('Credit score', String(Math.round(finance.credit)), 'Goes up when you pay on time'),
        finance.taxesPaid > 0 && row('Taxes withheld so far', formatMoney(finance.taxesPaid)),
      ),
      savingFor(session),
      finance.debts.length > 0 && h('h3', null, 'What you owe'),
      finance.debts.length > 0 &&
        h(
          'ul',
          { class: 'debts' },
          ...finance.debts.map((debt) =>
            h(
              'li',
              null,
              h('strong', null, `${debt.label}: ${formatMoney(debt.balance)}`),
              ` ${debt.apr > 0 ? `at ${debt.apr}% a year. ` : 'No interest. '}${formatMoney(debt.minPayment)} due ${when(debt.nextDueHour)}.`,
              debt.missed > 0 && ` Missed ${debt.missed}.`,
            ),
          ),
        ),
      options.length > 0 && h('h3', null, 'Move money'),
      h('div', { class: 'action-group two' }, ...options.map((o) => actionButton(o, pick))),
      h(
        'details',
        { class: 'listing', 'data-key': 'stocks' },
        h('summary', null, h('strong', null, 'Stocks'), ` (${data.stocks.length} companies)`),
        h(
          'p',
          { class: 'panel-note' },
          'Single companies can double, or fail and take everything you put in.',
        ),
        stockList(session, stocks, act),
      ),
      h('h3', null, 'Ledger'),
      entries.length === 0
        ? h(
            'p',
            null,
            'No money has moved yet. Every dollar in or out will be listed here with its reason.',
          )
        : h(
            'div',
            { class: 'table-wrap', tabIndex: 0 },
            h(
              'table',
              { class: 'ledger' },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h('th', null, 'When'),
                  h('th', null, 'What for'),
                  h('th', null, 'Amount'),
                  h('th', null, 'Left'),
                ),
              ),
              h(
                'tbody',
                null,
                ...entries.map((entry) =>
                  h(
                    'tr',
                    null,
                    h('td', null, `Day ${dayOf(entry.hour) + 1}`),
                    h('td', null, entry.reason),
                    h(
                      'td',
                      { class: entry.amount < 0 ? 'out' : 'in' },
                      `${entry.amount > 0 ? '+' : ''}${formatMoney(entry.amount)}`,
                    ),
                    h('td', null, formatMoney(entry.balance)),
                  ),
                ),
              ),
            ),
          ),
    );
    for (const details of el.querySelectorAll('details')) {
      details.open = unfolded.includes(details.dataset['key']);
    }
  });

export const lifeScreen = (session: Session, act: Act): Screen =>
  screen((el) => {
    const { state, data } = session;
    const { player } = state;
    const job = data.jobs.find((j) => j.id === player.job?.id);
    const pick = (option: ActionOption): void => act(option.action);
    const { housing, law } = player;
    const days = Math.floor((state.hour - housing.sinceHour) / 24);
    const stay = days === 0 ? 'since today' : days === 1 ? 'for a day' : `for ${days} days`;
    const home = housingName(housing.id);
    refill(
      el,
      ladderSection(state, data),
      milestoneSection(state),
      h(
        'dl',
        { class: 'rows' },
        row(
          'Home',
          home.charAt(0).toUpperCase() + home.slice(1),
          housing.rent > 0
            ? `${formatMoney(housing.rent)} every ${housing.periodDays} days, ${stay}`
            : `You have been here ${stay}`,
        ),
        housing.owed > 0 && row('Rent owed', formatMoney(housing.owed)),
        job && player.job
          ? row(
              'Job',
              job.title,
              `${job.employer}, ${formatMoney(player.job.hourlyWage)} an hour before tax`,
            )
          : row('Job', 'None', 'The diner, labor office, clinic and offices all hire'),
        player.job &&
          row(
            'Standing at work',
            `${Math.round(player.job.performance)} of 100`,
            player.job.warnings > 0
              ? `${player.job.warnings} ${player.job.warnings === 1 ? 'warning' : 'warnings'}`
              : undefined,
          ),
        ...player.otherJobs.map((other) => {
          const also = data.jobs.find((j) => j.id === other.id);
          return (
            also &&
            row(
              'Also',
              also.title,
              `${also.employer}, ${formatMoney(other.hourlyWage)} an hour, standing ${Math.round(other.performance)} of 100`,
            )
          );
        }),
        player.business &&
          row(
            'Business',
            data.balance.business[player.business.kind]
              ? player.business.kind.replace(/_/g, ' ')
              : '',
            `Last week ${formatMoney(player.business.lastProfit)}, reputation ${Math.round(player.business.reputation)}`,
          ),
        row(
          'You carry',
          player.items.length > 0 ? player.items.map(itemName).join(', ') : 'Nothing yet',
        ),
        Object.keys(player.things).length > 0 &&
          row(
            'You own',
            Object.entries(player.things)
              .map(([id, n]) => {
                const name = data.goods.find((g) => g.id === id)?.name ?? id;
                return n > 1 ? `${name} (${n})` : name;
              })
              .join(', '),
            'Good things around you add a little calm every day. The loan shop buys them used',
          ),
      ),
      h(
        'dl',
        { class: 'rows' },
        row(
          'Your name in town',
          reputationName(player.reputation),
          `${Math.round(player.reputation)} of 100. It counts with strangers and with employers`,
        ),
        player.car &&
          row(
            'Car',
            data.cars.find((c) => c.id === player.car!.id)?.name ?? 'Car',
            player.car.stolen
              ? 'Stolen. Any officer could read the plates'
              : `Worth about ${formatMoney(carValue(state as GameState))}`,
          ),
        player.garage.length > 0 &&
          row(
            'Garage',
            player.garage
              .map((car) => data.cars.find((c) => c.id === car.id)?.name ?? 'Car')
              .join(', '),
            `Worth about ${formatMoney(garageValue(state as GameState))}`,
          ),
        law.wanted > 0 &&
          law.wantedFor &&
          row(
            'Police',
            law.wanted > 60 ? 'Looking hard for you' : 'Looking for you',
            `For ${crimeName(law.wantedFor)}. It fades if you stay out of trouble`,
          ),
      ),
      player.garage.length > 0 &&
        h(
          'div',
          { class: 'action-group' },
          ...session.engine
            .getActions()
            .filter((o) => o.action.type === 'switch_car')
            .map((o) => actionButton(o, pick)),
        ),
      (law.arrests > 0 || law.charge) &&
        h(
          'dl',
          { class: 'rows' },
          row(
            'Record',
            law.record === 'none' ? 'No convictions' : `One or more: ${law.record}`,
            law.record === 'none' ? undefined : 'Counts against every job application',
          ),
          law.charge &&
            row(
              'Court',
              `Day ${law.charge.day + 1}`,
              `Charged with ${crimeName(law.charge.crime)}`,
            ),
        ),
      homeAndWork(state, data, act),
      h('h3', null, 'Skills'),
      h(
        'div',
        { class: 'meters' },
        ...SKILL_IDS.map((skill) => meter(SKILL_NAMES[skill], player.skills[skill])),
        meter('Self-defense', player.fighting),
      ),
      h(
        'p',
        { class: 'panel-note' },
        'Skills grow by doing the work, and by studying at the library.',
      ),
      h('h3', null, 'Pace and run'),
      h(
        'div',
        { class: 'action-group' },
        ...session.engine
          .getActions()
          .filter((o) => o.group === 'meta' && !isLeaving(o.action))
          .map((o) => actionButton(o, pick)),
      ),
    );
  });

export const peopleScreen = (session: Session): Screen =>
  screen((el) => {
    const { state, data } = session;
    const known = data.npcs.filter((def) => state.npcs[def.id]!.met);
    const others = Object.entries(state.known)
      .map(([id, one]) => ({ who: Number(id), one }))
      .sort((a, b) => b.one.trust - a.one.trust);
    refill(
      el,
      known.length === 0 && others.length === 0
        ? h('p', null, 'You have not met anyone yet. Talk to people where you find them.')
        : h(
            'ul',
            { class: 'known' },
            ...known.map((def) => {
              const npc = state.npcs[def.id]!;
              return h(
                'li',
                null,
                portrait(def.look, 3),
                h(
                  'div',
                  null,
                  h('strong', null, def.name),
                  h('p', null, npc.gone ? 'Moved away.' : `${def.role}.`),
                  meter('Trust', npc.trust),
                  meter('Closeness', npc.affection),
                  meter('Respect', npc.respect),
                  npc.loan !== 0 &&
                    h(
                      'p',
                      null,
                      npc.loan > 0
                        ? `Owes you ${formatMoney(npc.loan)}.`
                        : `You owe ${formatMoney(-npc.loan)}, due ${when(npc.loanDueHour)}.`,
                    ),
                  ...recentWords(npc),
                ),
              );
            }),
          ),
      others.length > 0 && h('h3', null, 'From the street'),
      others.length > 0 &&
        h(
          'ul',
          { class: 'known' },
          ...others.slice(0, 40).map(({ who, one }) => {
            const person = personOf(state, session.ctx, who);
            return h(
              'li',
              null,
              portrait(person.look, 3),
              h(
                'div',
                null,
                h('strong', null, person.name),
                h('p', null, `${capital(person.work)}, from ${homeOfResident(who)}.`),
                h('p', null, trustWords(one)),
              ),
            );
          }),
        ),
    );
  });

export const newsScreen = (session: Session): Screen =>
  screen((el) => {
    const { events, economy } = session.state;
    refill(
      el,
      h('h3', null, 'Headlines'),
      h(
        'ul',
        { class: 'log' },
        ...economy.headlines
          .slice(-12)
          .reverse()
          .map((line) =>
            h('li', null, h('small', null, `Day ${dayOf(line.hour) + 1}`), ' ', line.text),
          ),
      ),
      h('h3', null, 'What happened to you'),
      events.notices.length === 0
        ? h('p', null, 'Nothing yet.')
        : h(
            'ul',
            { class: 'log' },
            ...events.notices
              .slice()
              .reverse()
              .map((note) =>
                h('li', null, h('small', null, `Day ${dayOf(note.hour) + 1}`), ' ', note.text),
              ),
          ),
    );
  });

export function settingsScreen(settings: Settings, change: (next: Settings) => void): Screen {
  const el = h('div', { class: 'screen settings' });
  const update = (part: Partial<Settings>): void => {
    Object.assign(settings, part);
    change(settings);
  };
  const check = (label: string, value: boolean, set: (on: boolean) => void): HTMLElement =>
    h(
      'label',
      { class: 'field check' },
      h('input', {
        type: 'checkbox',
        checked: value,
        onChange: (e: Event) => set((e.target as HTMLInputElement).checked),
      }),
      h('span', null, label),
    );
  const range = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    set: (n: number) => void,
  ): HTMLElement => {
    const output = h('output', null, `${value}%`);
    return h(
      'label',
      { class: 'field' },
      h('span', null, label, ' ', output),
      h('input', {
        type: 'range',
        min: String(min),
        max: String(max),
        step: String(step),
        value: String(value),
        onInput: (e: Event) => {
          const n = Number((e.target as HTMLInputElement).value);
          output.textContent = `${n}%`;
          set(n);
        },
      }),
    );
  };
  el.append(
    range('Text size', settings.textSize, 85, 150, 5, (textSize) => update({ textSize })),
    range('Volume', Math.round(settings.volume * 100), 0, 100, 5, (n) =>
      update({ volume: n / 100 }),
    ),
    check('Music', settings.music, (music) => update({ music })),
    check('Reduce motion', settings.reducedMotion, (reducedMotion) => update({ reducedMotion })),
    check('Show how characters decide', settings.debug, (debug) => update({ debug })),
    h('h3', null, 'Keys'),
    h(
      'dl',
      { class: 'rows' },
      row('Walk or drive', 'Arrow keys or W A S D'),
      row('Talk to someone, look at a car, get in or out of yours', 'E'),
      row('Choose', '1 and 2 in the corner, 1 to 9 in the list, or Tab and Enter'),
      row('Go somewhere: type its name', '/'),
      row('Closer, farther away', '] and ['),
      row('Pause', 'P'),
      row('Faster, slower', '+ and -'),
      row('Go somewhere', 'G'),
      row('Money, people, you, news', 'M, F, Y, N'),
      row('Banking app', 'K'),
      row('Your jobs, or find work', 'J'),
      row('Stores and the city', 'O'),
      row('City map', 'C'),
      row('Stop walking, or what you are doing', 'X'),
      row('Hide or show the side panel', 'B'),
    ),
    h(
      'p',
      { class: 'panel-note' },
      'The game saves by itself in this browser, every day you play. To keep a copy or move it, use Export save file under More.',
    ),
  );
  return { el, refresh: () => undefined };
}
