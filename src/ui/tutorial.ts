/** The first minute: one thing to press at a time, and the game waits until it has been pressed. */
import { h, refill } from './dom.ts';

/** What the player just did. The game reports it, and the step that asked for it is done. */
export type Did = 'step' | 'list' | 'map' | 'close' | 'options' | 'bank' | 'work' | 'go' | 'chat';

export interface Lesson {
  wants: Did;
  /** How often. Walking takes a few steps before it is walking. */
  times?: number;
  text: string;
  /** What to point at. */
  shows?: string;
  /** Asked while a window is open, and shown inside it. */
  inWindow?: boolean;
}

export function lessons(touch: boolean, together: boolean): Lesson[] {
  const by = (keys: string, taps: string): string => (touch ? taps : keys);
  return [
    {
      ...{ wants: 'step', times: 3 },
      text: by('Walk around with the arrow keys or WASD.', 'Tap the ground to walk there.'),
    },
    {
      ...{ wants: 'list', shows: '.stage-tools [aria-keyshortcuts="B"]' },
      text:
        by('Press B for the list.', 'Tap List.') + ' It has everything you can do where you are.',
    },
    {
      ...{ wants: 'list', shows: '.stage-tools [aria-keyshortcuts="B"]' },
      text:
        by('Press B again.', 'Tap it again.') + ' You can have the list there or not, as you like.',
    },
    {
      ...{ wants: 'map', shows: '.stage-tools [aria-keyshortcuts="C"]' },
      text: by('Press C for the map.', 'Tap Map.'),
    },
    {
      ...{ wants: 'close', inWindow: true },
      text: `Pick any building here to walk to it. For now, ${by('press Esc', 'tap Close')} to close the map.`,
    },
    {
      ...{ wants: 'options', shows: '.face' },
      text: `${by('Click', 'Tap')} your face in the corner. Your money, people and settings are behind it.`,
    },
    {
      ...{ wants: 'bank', shows: '.controls' },
      text: by('Press K, or pick Banking app.', 'Tap Banking app.'),
    },
    {
      ...{ wants: 'close', inWindow: true },
      text: `Save, invest and pay debts here, once you have an account. ${by('Press Esc', 'Tap Close')} to close it.`,
    },
    {
      ...{ wants: 'work', shows: '.work' },
      text: by('Press J to look for work.', 'Tap Find work.'),
    },
    {
      ...{ wants: 'close', inWindow: true },
      text: `These are the jobs in town, and what each one asks for. ${by('Press Esc', 'Tap Close')} to close them.`,
    },
    ...(together
      ? [
          {
            ...{ wants: 'chat' as const, shows: '.stage-tools [aria-keyshortcuts="T"]' },
            text:
              by('Press T to chat.', 'Tap Chat.') + ' What you say also appears over your head.',
          },
        ]
      : []),
    {
      ...{ wants: 'go', shows: '.stage-tools .find' },
      text: by(
        `Last one. ${together ? 'Press Esc to leave the chat box. Then press' : 'Press'} / and type shelter, then press Enter to walk there.`,
        'Last one. Tap Where to?, type shelter and pick it to walk there.',
      ),
    },
  ];
}

export interface Tutorial {
  did(what: Did): void;
  /** A window opened or closed: moves to where it can be seen. */
  place(): void;
  start(): void;
  active(): boolean;
}

export function createTutorial(options: {
  /** Where it sits while no window is open. */
  game: HTMLElement;
  lessons: Lesson[];
  touch: boolean;
  onEnd: () => void;
}): Tutorial {
  const { game, lessons: all, touch, onEnd } = options;
  const el = h('section', { class: 'tutorial', 'aria-label': 'Tutorial', 'aria-live': 'polite' });
  /** -1 is the question at the start, and one past the last lesson is the goodbye. */
  let at: number | null = null;
  let count = 0;
  let pointed: Element | null = null;

  const button = (key: string, label: string, look: string, onClick: () => void): HTMLElement =>
    h(
      'button',
      {
        ...{ type: 'button', class: look, 'data-key': key },
        onClick: (event: MouseEvent) => {
          // After a click the keys belong to the game. Whoever came by keyboard stays on the buttons.
          if (event.detail > 0) (document.activeElement as HTMLElement | null)?.blur();
          onClick();
        },
      },
      label,
    );
  function move(to: number | null): void {
    at = to;
    count = 0;
    if (to === null) {
      el.remove();
      point(null);
      onEnd();
      return;
    }
    const lesson = all[to];
    const leave = button('leave', "I've played before", 'plain', () => move(null));
    if (to < 0) {
      refill(
        el,
        h('p', null, h('strong', null, 'New here?'), ' Learn the game in about a minute.'),
        h(
          'div',
          { class: 'tutorial-buttons' },
          button('next', 'Show me how', 'primary', () => move(0)),
          button('leave', "I've played before", 'secondary', () => move(null)),
        ),
      );
    } else if (lesson) {
      refill(
        el,
        h('p', { class: 'tutorial-count' }, `${to + 1} of ${all.length}`),
        h('p', { class: 'tutorial-text' }, lesson.text),
        h(
          'div',
          { class: 'tutorial-buttons' },
          button('skip', 'Skip this one', 'plain', () => skip(lesson)),
          leave,
        ),
      );
    } else {
      refill(
        el,
        h('p', null, h('strong', null, 'That is all you need.')),
        h(
          'p',
          { class: 'tutorial-text' },
          touch
            ? 'Go up to a door to go in, and tap things and people to use them or talk. Your goal is at the top: tap it to go there.'
            : 'Go up to a door to go in. Space uses what is next to you, and E talks to people. Your goal is at the top left: click it to go there.',
        ),
        h('p', { class: 'tutorial-count' }, 'To see this again: Options, More, Tutorial.'),
        h(
          'div',
          { class: 'tutorial-buttons' },
          button('next', 'Start playing', 'primary', () => move(null)),
        ),
      );
    }
    place();
  }
  function skip(lesson: Lesson): void {
    // Past a window that was never opened there is nothing to close.
    const next = at! + 1;
    move(!lesson.inWindow && all[next]?.inWindow ? next + 1 : next);
  }
  function point(to: Element | null): void {
    if (to === pointed) return;
    pointed?.classList.remove('pointed-at');
    to?.classList.add('pointed-at');
    pointed = to;
  }
  function place(): void {
    if (at === null) return;
    const lesson = all[at];
    const top = [...document.querySelectorAll('dialog[open]')].at(-1);
    // A window that needs an answer has nothing to do with the lesson.
    const over = lesson?.inWindow && top?.querySelector('.close') ? top : null;
    const parent = over ?? game;
    if (el.parentElement !== parent) parent.prepend(el);
    el.classList.toggle('in-window', over !== null);
    point(lesson?.shows ? game.querySelector(lesson.shows) : null);
  }

  return {
    did(what) {
      if (at === null || all[at]?.wants !== what) return;
      count++;
      if (count >= (all[at]!.times ?? 1)) move(at + 1);
    },
    place,
    start: () => move(-1),
    active: () => at !== null,
  };
}
