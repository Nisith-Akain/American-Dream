/** The side panel: what can be done here and now, or how the routine is going. */
import { placeName } from '../game/map.ts';
import { housingName } from '../sim/core/context.ts';
import { canStop } from '../sim/core/engine.ts';
import { formatMoney } from '../sim/core/prices.ts';
import { monthlyExpenses, provenIncome } from '../sim/core/status.ts';
import type { Action, ActionOption, PlaceId, Routine, SkillId } from '../sim/core/types.ts';
import { SKILL_IDS } from '../sim/core/types.ts';
import { npcsHere } from '../sim/npc/npcSystem.ts';
import { h, refill } from './dom.ts';
import { firstDay, firstDayCard, goalCard } from './firstDay.ts';
import { currentGoal } from './goals.ts';
import { actionButton, bar, keyHint, portrait, SKILL_NAMES } from './parts.ts';
import { storeEntry } from './stores.ts';
import type { Session } from './session.ts';

export interface PanelHooks {
  act(action: Action): void;
  walkTo(place: PlaceId): void;
  talkTo(npc: string): void;
  open(screen: 'money' | 'people' | 'shop' | 'cars' | 'stores', wanted?: string | null): void;
}
export interface PanelView {
  /** Null while the player is out on the street between places. */
  at: PlaceId | null;
  walking: boolean;
  /** The part of town the player is in. */
  district: string;
}
export interface Panel {
  el: HTMLElement;
  update(session: Session, view: PanelView): void;
  /** Picks the numbered action, for keyboard play. */
  pick(number: number): void;
}

/** The first few choices inside a fold, so that nothing is hidden behind its title. */
const names = (options: ActionOption[]): string =>
  options
    .slice(0, 2)
    .map((o) => o.label.replace(/ \(.*\)$/, '').toLowerCase())
    .join(', ') + (options.length > 2 ? '…' : '');

const whole = (cents: number): string => formatMoney(Math.round(cents / 100) * 100);

export function createPanel(hooks: PanelHooks): Panel {
  const heading = h('h2', { class: 'panel-title', tabIndex: -1 });
  const body = h('div', { class: 'panel-body' });
  const el = h('section', { class: 'panel', 'aria-label': 'What you can do' }, heading, body);
  let signature = '';
  /** What the keyboard was on before the panel turned into a progress bar. */
  let returnTo: string | undefined;
  let numbered: ActionOption[] = [];
  let progress: { label: HTMLElement; fill: HTMLElement } | null = null;

  const act = (option: ActionOption): void => hooks.act(option.action);

  /** One foldable card per home, with a button for each down payment. */
  function homeList(options: ActionOption[], data: Session['data']): HTMLElement {
    return h(
      'div',
      { class: 'action-group' },
      ...data.homes.map((home) => {
        const offers = options.filter(
          (o) => o.action.type === 'buy_home' && o.action.home === home.id,
        );
        const price = offers[0]?.label.match(/\(([^)]+)\)/)?.[1] ?? '';
        return h(
          'details',
          { class: 'listing', 'data-key': `home-${home.id}` },
          h(
            'summary',
            null,
            h('strong', null, home.name),
            ` ${price}, ${home.bedrooms} ${home.bedrooms === 1 ? 'bedroom' : 'bedrooms'}`,
          ),
          h('p', { class: 'panel-note' }, home.blurb),
          ...offers.map((offer) =>
            actionButton(
              {
                ...offer,
                label: offer.label.split(', ').at(-1)!,
                hint: offer.hint!.replace(`${home.blurb} `, ''),
              },
              act,
              null,
            ),
          ),
        );
      }),
    );
  }

  /** Buys or runs the store here. In the faster modes, opens all of them. */
  function storeButton(session: Session, at: PlaceId | null): HTMLElement | null {
    const entry = storeEntry(session, at);
    if (!entry) return null;
    return h(
      'button',
      {
        type: 'button',
        class: 'action shelves',
        'data-key': 'stores',
        onClick: () => hooks.open('stores', entry.store),
      },
      h('span', { class: 'action-label' }, entry.label),
      h('span', { class: 'action-note' }, entry.note),
    );
  }

  let lastPlace: PlaceId | null = null;
  /** Someone who opens these wants them open in the next place as well. */
  let restOpen = false;
  let hidFirstDay = false;
  let shutOpen = false;
  body.addEventListener(
    'click',
    (event) => {
      const fold = (event.target as Element).closest('summary')?.parentElement;
      if (!(fold instanceof HTMLDetailsElement)) return;
      if (fold.dataset['key'] === 'anywhere') restOpen = !fold.open;
      if (fold.dataset['key'] === 'shut') shutOpen = !fold.open;
    },
    true,
  );
  function dayPanel(session: Session, view: PanelView): void {
    const { state, ctx } = session;
    const options = session.engine.getActions();
    const usable = (option: ActionOption): boolean =>
      option.group === 'place' || option.group === 'life';
    // Only inside: out on the street the player has left the shop, and what it sells.
    const homes = view.at === null ? [] : options.filter((o) => o.action.type === 'buy_home');
    const shelves = view.at === null ? [] : options.filter((o) => o.group === 'shop');
    const here =
      view.at === null
        ? []
        : options.filter(
            (o) =>
              (o.group === 'place' && !['buy_home', 'buy_car'].includes(o.action.type)) ||
              o.group === 'spot',
          );
    const cars = view.at === null ? [] : options.filter((o) => o.action.type === 'buy_car');
    const anywhere = options.filter((o) => o.group === 'life' && usable(o));
    // Sleeping and waiting are how a day moves on, so they are never folded away.
    const passing = anywhere.filter(
      (o) => o.enabled && ['sleep', 'wait', 'skip'].includes(o.action.type),
    );
    const anytime = anywhere.filter((o) => !passing.includes(o));
    const crimes = options.filter((o) => o.group === 'crime');
    const modes = options.filter((o) => o.action.type === 'set_mode' && o.enabled);
    here.sort((a, b) => Number(b.enabled) - Number(a.enabled));
    numbered = [...here, ...passing, ...anytime].filter((o) => o.enabled).slice(0, 9);
    const numberOf = (option: ActionOption): number | null => {
      const index = numbered.indexOf(option);
      return index < 0 ? null : index + 1;
    };
    const people = view.at === null ? [] : npcsHere(state, ctx, view.at);
    heading.textContent = view.at === null ? 'On the street' : placeName(view.at);
    const open = here.filter((o) => o.enabled);
    const shut = here.filter((o) => !o.enabled);
    // With nothing to do in this place, what can be done anywhere is the main thing.
    const busyHere = open.length + shelves.length + cars.length + homes.length;
    const first = firstDay(state, hidFirstDay);
    const goal = currentGoal(state, session.data);
    const parts: (HTMLElement | null)[] = [
      first &&
        firstDayCard(first, () => {
          hidFirstDay = true;
          body.querySelector('.first-day')?.remove();
        }),
      goal.steps ? goalCard(goal.text, goal.steps) : null,
      view.at === null
        ? h(
            'p',
            { class: 'panel-note' },
            `You are in ${view.district}. Walk up to a door, or type where you want to go.`,
          )
        : null,
      people.length > 0
        ? h(
            'div',
            { class: 'people-here' },
            ...people.map((def) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'person',
                  'data-key': `npc-${def.id}`,
                  onClick: () => hooks.talkTo(def.id),
                },
                portrait(def.look, 2),
                h('span', null, `Talk to ${def.name}`),
              ),
            ),
          )
        : null,
      shelves.length > 0
        ? h(
            'button',
            {
              type: 'button',
              class: 'action shelves',
              'data-key': 'shop',
              onClick: () => hooks.open('shop'),
            },
            h(
              'span',
              { class: 'action-label' },
              shelves[0]!.action.type === 'buy' ? 'See what is for sale' : 'Sell your things',
            ),
            h('span', { class: 'action-cost' }, String(shelves.length)),
            h(
              'span',
              { class: 'action-note' },
              shelves[0]!.action.type === 'buy'
                ? 'Buy whatever you can pay for.'
                : 'They pay about a third of the price.',
            ),
          )
        : null,
      cars.length > 0
        ? h(
            'button',
            {
              type: 'button',
              class: 'action shelves',
              'data-key': 'cars',
              onClick: () => hooks.open('cars'),
            },
            h('span', { class: 'action-label' }, 'Look at the cars'),
            h('span', { class: 'action-cost' }, String(cars.length)),
            h(
              'span',
              { class: 'action-note' },
              `From ${formatMoney(Math.min(...cars.map((o) => o.cost)))}. One of them could be yours.`,
            ),
          )
        : null,
      storeButton(session, view.at),
      homes.length > 0 ? homeList(homes, session.data) : null,
      open.length > 0 ? group(null, open, numberOf) : null,
      passing.length > 0 ? group('Let time pass', passing, numberOf) : null,
      modes.length > 0 ? group('A faster pace', modes, numberOf) : null,
      anytime.length > 0
        ? h(
            'details',
            { class: 'listing', open: busyHere === 0 || restOpen, 'data-key': 'anywhere' },
            h('summary', null, `Other things to do (${anytime.length}): ${names(anytime)}`),
            ...anytime.map((option) => actionButton(option, act, numberOf(option))),
          )
        : null,
      crimes.length > 0
        ? h(
            'details',
            { class: 'listing', 'data-key': 'crime' },
            h('summary', null, 'Break the law: quick money, real risk of arrest or a fight'),
            ...crimes.map((option) => actionButton(option, act, null)),
          )
        : null,
      shut.length > 0
        ? h(
            'details',
            { class: 'listing', open: shutOpen, 'data-key': 'shut' },
            h('summary', null, `Not possible right now (${shut.length})`),
            ...shut.map((option) => actionButton(option, act, null)),
          )
        : null,
    ];
    // Somewhere new: start at the top.
    const moved = view.at !== lastPlace;
    lastPlace = view.at;
    const wasOpen = [...body.querySelectorAll<HTMLDetailsElement>('details[open]')].map(
      (d) => d.dataset['key']!,
    );
    refill(body, parts);
    for (const key of wasOpen) {
      const again = body.querySelector<HTMLDetailsElement>(`details[data-key="${key}"]`);
      if (again && !moved) again.open = true;
    }
    if (moved) body.scrollTop = 0;
  }

  /** The heading holds the focus while there is nothing to press, then hands it back. */
  function keepFocus(busy: boolean): void {
    const now = document.activeElement;
    if (now !== heading && el.contains(now)) return;
    const again =
      returnTo === undefined
        ? null
        : body.querySelector<HTMLElement>(`[data-key="${CSS.escape(returnTo)}"]`);
    const next = busy
      ? heading
      : (again ?? body.querySelector<HTMLElement>('button:not([aria-disabled])'));
    (next ?? heading).focus({ preventScroll: next === heading });
  }

  function group(
    title: string | null,
    options: ActionOption[],
    numberOf: (option: ActionOption) => number | null,
  ): HTMLElement {
    return h(
      'div',
      { class: 'action-group' },
      title !== null && h('h3', null, title),
      ...options.map((option) => actionButton(option, act, numberOf(option))),
    );
  }

  function busyPanel(session: Session): void {
    const { activity } = session.state.player;
    if (!activity) return;
    heading.textContent = activity.label;
    const label = h('p', { class: 'panel-note', role: 'status' });
    const fill = bar(0);
    progress = { label, fill };
    numbered = [];
    // Waiting on is one press, not one press and then a wait for the next.
    const longer =
      activity.type === 'wait' && activity.ref === 'wait'
        ? h(
            'button',
            {
              type: 'button',
              class: 'secondary',
              'data-key': 'longer',
              onClick: () => hooks.act({ type: 'wait', hours: 1 }),
            },
            'Wait an hour more',
          )
        : null;
    const stop = canStop(activity)
      ? h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            'data-key': 'stop',
            onClick: () => hooks.act({ type: 'stop_activity' }),
          },
          'Stop',
          keyHint('X'),
        )
      : null;
    refill(body, label, h('div', { class: 'progress' }, fill), longer, stop);
  }

  function routinePanel(session: Session): void {
    const { state, data } = session;
    const { player } = state;
    const { routine } = player;
    const set = (change: Partial<Routine>): void =>
      hooks.act({ type: 'set_routine', routine: { ...routine, ...change } });
    const choose = <T extends string>(
      key: string,
      label: string,
      value: T,
      choices: Record<T, string>,
      onPick: (value: T) => void,
    ): HTMLElement =>
      h(
        'label',
        { class: 'field' },
        h('span', null, label),
        h(
          'select',
          {
            'data-key': key,
            onChange: (event: Event) => onPick((event.target as HTMLSelectElement).value as T),
          },
          ...(Object.entries(choices) as [T, string][]).map(([id, text]) =>
            h('option', { value: id, selected: id === value }, text),
          ),
        ),
      );
    const spare =
      routine.extraToFund >= 60
        ? 'grow'
        : routine.extraToDebt >= 90
          ? 'debt'
          : routine.extraToSavings >= 90
            ? 'save'
            : 'even';
    const splits = {
      even: { extraToDebt: 50, extraToSavings: 50, extraToFund: 0 },
      debt: { extraToDebt: 100, extraToSavings: 0, extraToFund: 0 },
      save: { extraToDebt: 0, extraToSavings: 100, extraToFund: 0 },
      grow: { extraToDebt: 20, extraToSavings: 20, extraToFund: 60 },
    };
    const job = data.jobs.find((j) => j.id === player.job?.id);
    const working = job
      ? `${job.title}, ${job.employer}`
      : player.business
        ? 'Running your own business'
        : 'No work';
    const left = provenIncome(state, data) - monthlyExpenses(state, data);
    heading.textContent = state.mode === 'week' ? 'Week by week' : 'Month by month';
    const options = session.engine.getActions();
    const modes = options.filter(
      (o) => o.action.type === 'set_mode' && (o.action.mode === 'day' || o.enabled),
    );
    numbered = modes;
    const errand = (place: PlaceId, text: string): HTMLElement =>
      h(
        'button',
        {
          type: 'button',
          class: 'place',
          'data-key': `errand-${place}`,
          onClick: () => hooks.walkTo(place),
        },
        text,
      );
    refill(
      body,
      h('p', { class: 'panel-note' }, `${working}. Living in ${housingName(player.housing.id)}.`),
      h(
        'p',
        { class: 'panel-note' },
        left >= 0
          ? `After basic costs, about ${whole(left)} a month is left.`
          : `Basic costs run about ${whole(-left)} a month more than you earn.`,
      ),
      choose(
        'r-meals',
        'Meals',
        routine.meals,
        { home: 'Cook at home', cheap: 'Cheap food out', restaurant: 'Eat out often' },
        (meals) => set({ meals }),
      ),
      choose(
        'r-free',
        'Free time',
        routine.freeTime,
        { rest: 'Rest', study: 'Study', friends: 'See people', extra_work: 'Pick up extra work' },
        (freeTime) => set({ freeTime }),
      ),
      routine.freeTime === 'study' &&
        choose(
          'r-skill',
          'Study',
          routine.studySkill,
          Object.fromEntries(SKILL_IDS.map((s) => [s, SKILL_NAMES[s]])) as Record<SkillId, string>,
          (studySkill) => set({ studySkill }),
        ),
      choose(
        'r-spare',
        'Spare money',
        spare,
        {
          even: 'Half debts, half savings',
          debt: 'All to debts',
          save: 'All to savings',
          grow: 'Mostly the index fund',
        },
        (value) => set(splits[value]),
      ),
      choose(
        'r-buffer',
        'Always keep at hand',
        String(routine.buffer ?? 1) as '1' | '2' | '3' | '6',
        { 1: 'One month of costs', 2: 'Two months', 3: 'Three months', 6: 'Six months' },
        (months) => set({ buffer: Number(months) }),
      ),
      storeButton(session, null),
      h(
        'div',
        { class: 'action-group' },
        h('h3', null, 'Pace'),
        ...modes.map((option, i) => actionButton(option, act, i + 1)),
      ),
      h(
        'div',
        { class: 'action-group' },
        h('h3', null, 'Big decisions'),
        h('p', { class: 'panel-note' }, 'These take you back to day by day.'),
        h(
          'div',
          { class: 'places' },
          errand('apartments', 'Rent somewhere better'),
          errand('realty', 'Buy a home'),
          errand('airport', 'Take a vacation'),
          errand('bank', 'Start a business'),
          errand('offices', 'Look for office work'),
          errand('clinic', 'See a doctor'),
        ),
      ),
    );
  }

  return {
    el,
    update(session, view) {
      const { state } = session;
      const { activity } = state.player;
      const busy = state.mode === 'day' && activity !== null;
      const next = busy
        ? `busy ${activity.label} ${activity.hoursTotal}`
        : state.mode === 'day'
          ? JSON.stringify([
              'day',
              view,
              session.engine.getActions(),
              view.at && npcsHere(state, session.ctx, view.at).map((n) => n.id),
              currentGoal(state, session.data),
              firstDay(state, hidFirstDay),
            ])
          : JSON.stringify([
              state.mode,
              state.player.routine,
              state.player.job?.id,
              state.player.housing.id,
              storeEntry(session, null)?.label,
              Math.floor(state.hour / 168),
            ]);
      if (next !== signature) {
        signature = next;
        progress = null;
        el.dataset['kind'] = busy ? 'busy' : state.mode;
        const focused = document.activeElement as HTMLElement | null;
        const inside = el.contains(focused);
        if (busy && inside && focused !== heading) returnTo = focused?.dataset['key'];
        if (busy) busyPanel(session);
        else if (state.mode === 'day') dayPanel(session, view);
        else routinePanel(session);
        if (inside) keepFocus(busy);
      }
      if (progress && activity) {
        const { hoursLeft, hoursTotal } = activity;
        progress.label.textContent = `${hoursLeft} ${hoursLeft === 1 ? 'hour' : 'hours'} left`;
        progress.fill.style.width = `${(1 - hoursLeft / hoursTotal) * 100}%`;
      }
    },
    pick(number) {
      const option = numbered[number - 1];
      if (option) act(option);
    },
  };
}
