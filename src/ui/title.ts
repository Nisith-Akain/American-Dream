/** The start screen: the street where the run begins, and everything to choose before it does. */
import { DEMO, FULL_GAME } from '../demo.ts';
import type { City, GameData } from '../data/schemas/index.ts';
import { PLAYER_LOOKS } from '../game/art.ts';
import { dayOf } from '../sim/core/clock.ts';
import { formatMoney, toCents } from '../sim/core/prices.ts';
import { DIFFICULTIES, type Difficulty, type GameState } from '../sim/core/types.ts';
import { MOST_START, NO_START, type Start } from '../sim/work/headStart.ts';
import { DIFFICULTY_NAMES, DIFFICULTY_NOTES } from './difficulty.ts';
import { h } from './dom.ts';
import { endingsList } from './endingsFound.ts';
import { peopleField, startFields } from './headStart.ts';
import { dailyRun, randomSeed, type RunLink } from './link.ts';
import { capital } from './parts.ts';
import { loadSetup, saveSetup } from './storage.ts';
import { drawStreet, type Setup } from './titleScene.ts';

export interface NewRun {
  cityId: string;
  seed: string;
  name: string;
  sprite: number;
  difficulty?: Difficulty;
  /** One of the people in balance.json, by id. */
  who?: string;
  start?: Start;
}
export interface TitleOptions {
  /** Endings found so far, by id. */
  found: readonly string[];
  data: GameData;
  link: RunLink;
  saved: GameState | null;
  onStart(run: NewRun): void;
  onContinue(state: GameState): void;
  onExport(state: GameState): void;
  onImport(): void;
  onSettings(): void;
  onSources(cityId: string): void;
  /** Only in the desktop app: a page cannot find other computers. */
  onFriends: ((run: NewRun) => void) | null;
  /** The name of the world this page was handed out by, for people who came in with a browser. */
  guestOf: string | null;
}

export interface Title {
  el: HTMLElement;
  /** Day one: the choices slide away and the player gets up. `then` is called once, after it. */
  setOff(run: NewRun, then: () => void): void;
}
/** How long the sign of day one hangs there for those who do not press its button. */
const DAY_ONE_MS = 4500;

const cents = (dollars: number): string => formatMoney(toCents(dollars));
/** The whole problem in two numbers. */
function citySign(city: City): HTMLElement[] {
  const wage = city.minimumWage.value;
  const rent = city.housing.studio.value;
  return [
    h('b', null, city.name),
    h('span', null, `${Math.ceil(rent / wage)} hours of work for the rent`),
    h(
      'span',
      { class: 'more' },
      `Before tax, at ${cents(wage)} an hour. A studio is ${cents(rent)} a month.`,
    ),
  ];
}
const withWhat = ({ money, job }: Start): string =>
  `${formatMoney(money)}${job ? ' and a job' : ''}`;

/** What was chosen last time, as far as it still makes sense. The seed is new every time. */
function lastTime(data: GameData): {
  city: string | null;
  who: string;
  look: number;
  name: string;
  difficulty: Difficulty;
  start: Start;
} {
  const { city, who, look, name, difficulty, money, job } = loadSetup();
  const { people } = data.balance;
  const cash = Number.isSafeInteger(money) ? (money as number) : 0;
  return {
    city: typeof city === 'string' && city in data.cities ? city : null,
    who: people.find(({ id }) => id === who)?.id ?? people[0]!.id,
    look: PLAYER_LOOKS[look as number] ? (look as number) : 0,
    name: typeof name === 'string' ? name.slice(0, 20) : '',
    difficulty: DIFFICULTIES.find((id) => id === difficulty) ?? 'easy',
    start: { ...NO_START, money: cash > 0 && cash <= MOST_START ? cash : 0, job: job === true },
  };
}

export function titleScreen(options: TitleOptions): Title {
  const { data, link, guestOf } = options;
  const saved = options.saved && !options.saved.ending ? options.saved : null;
  const ids = Object.keys(data.cities);
  const before = lastTime(data);
  let cityId =
    link.cityId !== null && ids.includes(link.cityId) ? link.cityId : (before.city ?? ids[0]!);
  let { look: sprite, difficulty, who, start } = before;
  const setup: Setup = { city: 0, who, look: 0, weather: 0, dollars: 0, job: false };

  const canvas = h('canvas', { class: 'setup-street', 'aria-hidden': 'true' });
  const name = h('input', {
    ...{ type: 'text', class: 'setup-name', 'aria-label': 'Name', value: before.name },
    ...{ maxlength: '20', placeholder: 'Sam', autocomplete: 'off', spellcheck: 'false' },
    onInput: () => changed(),
  });
  const turn = (by: number): void => {
    sprite = (sprite + by + PLAYER_LOOKS.length) % PLAYER_LOOKS.length;
    street.hop();
    changed();
  };
  const arrow = (side: string, by: number, label: string): HTMLElement =>
    h('button', {
      ...{ type: 'button', class: `setup-look ${side}`, 'aria-label': label },
      onClick: () => turn(by),
    });
  const rider = h(
    'div',
    { class: 'setup-rider' },
    name,
    arrow('left', -1, 'Previous look'),
    arrow('right', 1, 'Next look'),
  );
  const stage = h('div', { class: 'setup-stage' }, rider);

  const signs = ids.map((id) =>
    h('input', {
      ...{ type: 'radio', name: 'city', value: id },
      onChange: () => {
        cityId = id;
        changed();
      },
    }),
  );
  const cities = h(
    'fieldset',
    { class: 'setup-cities' },
    h('legend', { class: 'visually-hidden' }, 'Choose a city'),
    ...ids.map((id, i) => h('label', null, signs[i]!, ...citySign(data.cities[id]!))),
  );
  const people = peopleField(data, who, (id) => {
    who = id;
    street.hop();
    changed();
  });

  const hint = h('p', { class: 'setup-hint', role: 'status' });
  const levels = h(
    'fieldset',
    { class: 'setup-levels' },
    h('legend', null, 'Difficulty'),
    h(
      'div',
      null,
      ...DIFFICULTIES.map((id) =>
        h(
          'label',
          null,
          h('input', {
            ...{ type: 'radio', name: 'level', value: id, checked: id === difficulty },
            onChange: () => {
              difficulty = id;
              changed();
            },
          }),
          DIFFICULTY_NAMES[id],
        ),
      ),
    ),
    hint,
  );
  const begin = startFields(
    'Start with',
    "In a friend's world, the host decides.",
    start,
    (next) => {
      start = next;
      changed();
    },
  );
  const seed = h('input', {
    ...{ type: 'text', maxlength: '40', pattern: '[\\w \\-]{1,40}', 'aria-label': 'Seed' },
    title: 'Letters, numbers, spaces and dashes',
    ...{ value: link.seed ?? '', placeholder: 'Random', autocomplete: 'off', spellcheck: 'false' },
  });
  const plain = (label: string, onClick: () => void): HTMLElement =>
    h('button', { type: 'button', class: 'plain', onClick }, label);
  const daily = dailyRun(ids);
  const extras = h(
    'div',
    { class: 'setup-options', id: 'setup-options', hidden: true },
    levels,
    begin.el,
    h(
      'div',
      { class: 'setup-seed' },
      h('span', { 'aria-hidden': 'true' }, 'Seed'),
      h(
        'div',
        null,
        seed,
        h('button', { type: 'button', onClick: () => (seed.value = randomSeed()) }, 'Roll'),
      ),
    ),
    h(
      'div',
      { class: 'setup-more' },
      plain(`Today's challenge: 7 days in ${data.cities[daily.cityId]!.name}`, () =>
        options.onStart({ ...daily, sprite, name: name.value, difficulty: 'normal' }),
      ),
      plain('Import save file', options.onImport),
      saved && plain('Export save file', () => options.onExport(saved)),
      plain('Where do these numbers come from?', () => options.onSources(cityId)),
      plain('Settings', options.onSettings),
    ),
    options.found.length > 0 && endingsList(options.found),
  );
  const more = h(
    'button',
    {
      ...{ type: 'button', 'aria-expanded': 'false', 'aria-controls': 'setup-options' },
      onClick: () => showExtras(extras.hidden !== false),
    },
    'Options',
  );
  function showExtras(open: boolean): void {
    extras.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
    if (open) extras.scrollIntoView({ block: 'nearest' });
  }

  const friends =
    options.onFriends &&
    h(
      'button',
      {
        ...{ type: 'button', class: guestOf === null ? undefined : 'go' },
        onClick: () =>
          options.onFriends!({
            ...{ cityId, sprite, difficulty, name: name.value, who, start },
            // Anything the server would not take is left to chance.
            seed: /^[\w -]{1,40}$/.test(seed.value.trim()) ? seed.value.trim() : '',
          }),
      },
      guestOf === null ? 'Play with friends' : `Join ${guestOf}`,
    );
  const go = h('button', { type: 'submit', class: guestOf === null ? 'go' : undefined });
  const note =
    link.seed !== null
      ? 'You were sent a run to try. Same city, same luck. The choices are yours.'
      : saved && 'Starting a new run replaces the saved one.';
  const form = h(
    'form',
    {
      class: 'setup',
      onSubmit: (event: Event) => {
        event.preventDefault();
        options.onStart({
          ...{ cityId, sprite, name: name.value, difficulty, who, start },
          seed: seed.value.trim() || randomSeed(),
        });
      },
    },
    h(
      'h1',
      null,
      h('span', null, 'American Dream'),
      ' ',
      h('span', null, DEMO ? 'Demo' : 'Day One'),
    ),
    cities,
    stage,
    people,
    extras,
    h(
      'div',
      { class: 'setup-go' },
      more,
      saved &&
        h(
          'button',
          { type: 'button', onClick: () => options.onContinue(saved) },
          `Continue day ${dayOf(saved.hour) + 1} in ${data.cities[saved.cityId]?.name ?? 'your city'}`,
        ),
      go,
      friends,
      DEMO && h('a', { href: FULL_GAME }, 'Get the full game'),
    ),
    note && h('p', { class: 'setup-note' }, note),
  );
  // What is wrong has to be seen to be put right.
  form.addEventListener('invalid', () => showExtras(true), true);

  const story = h('p');
  const up = h('button', { type: 'button' }, 'Get up');
  const day = h(
    'section',
    { class: 'setup-day', 'aria-live': 'polite', hidden: true },
    h('div', null, h('h2', null, 'Day one'), story, up),
  );
  const el = h('main', { class: 'title' }, canvas, form, day);
  const street = drawStreet({
    ...{ cv: canvas, stage, rider, cities: ids, setup },
    calm: () =>
      document.documentElement.classList.contains('still') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches,
    onCity: (city) => {
      cityId = ids[city]!;
      changed();
    },
  });
  /** Brings the street, the words and what is remembered in line with the choices. */
  function changed(): void {
    setup.city = ids.indexOf(cityId);
    setup.who = who;
    setup.look = sprite;
    setup.weather = DIFFICULTIES.indexOf(difficulty);
    setup.dollars = start.money / 100;
    setup.job = start.job;
    signs[setup.city]!.checked = true;
    go.textContent = guestOf === null ? `Start with ${withWhat(start)}` : 'Play alone';
    hint.textContent = `${capital(DIFFICULTY_NOTES[difficulty])}.`;
    saveSetup({
      ...{ city: cityId, who, look: sprite, name: name.value, difficulty },
      ...{ money: start.money, job: start.job },
    });
  }
  changed();

  return {
    el,
    setOff(run, then) {
      setup.city = ids.indexOf(run.cityId);
      const begins = run.start ?? NO_START;
      story.textContent = `You wake up on a park bench in ${data.cities[run.cityId]!.name} with ${withWhat(begins)}. The rents, wages and prices are real. You have five years.`;
      day.hidden = false;
      form.inert = true;
      window.scrollTo(0, 0);
      street.setOff();
      el.classList.add('setting-off');
      let left = false;
      const leave = (): void => {
        // The page may have been left another way, such as into a friend's world.
        if (left || !el.isConnected) return;
        left = true;
        then();
      };
      up.addEventListener('click', leave);
      up.focus({ preventScroll: true });
      setTimeout(leave, DAY_ONE_MS);
    },
  };
}
