import { findDesktop } from '../net/browser.ts';
import { copyText } from './copy.ts';
import type { GameData } from '../data/schemas/index.ts';
import { dayOf } from '../sim/core/clock.ts';
import { cityOf } from '../sim/core/prices.ts';
import type { GameState } from '../sim/core/types.ts';
import { h } from './dom.ts';
import { endingsList, whatIf } from './endingsFound.ts';
import { makeLink } from './link.ts';
import { cardBlob, drawCard, headline, shareText, type CardData } from './resultCard.ts';

export function cardFor(state: Readonly<GameState>, data: GameData): CardData {
  const { ending, finance, player } = state;
  if (!ending) throw new Error('The run has not ended');
  const day = Math.max(1, dayOf(ending.hour));
  return {
    title: ending.title,
    dayCount: day,
    cityName: cityOf(state as GameState, data).name,
    playerName: player.name,
    netWorth: ending.netWorth,
    history: [...finance.netWorthHistory, { day, value: ending.netWorth }],
    definingMoment: ending.definingMoment,
    seed: state.seed,
  };
}

export function resultScreen(
  state: Readonly<GameState>,
  data: GameData,
  again: (sameSeed: boolean) => void,
  /** Carries on with the same life, where that is possible. */
  goOn: (() => void) | null,
  found: readonly string[] = [],
): HTMLElement {
  const missed = whatIf(state, data);
  const card = cardFor(state, data);
  const { ending } = state;
  const canvas = h('canvas', { class: 'card', role: 'img', 'aria-label': headline(card) });
  drawCard(canvas, card);
  // The desktop app has no address that a friend could open.
  const link = findDesktop() ? state.seed : makeLink(location.href, state.cityId, state.seed);
  const status = h('p', { class: 'panel-note', role: 'status' });
  const copy = async (text: string, done: string): Promise<void> => {
    if (await copyText(text)) status.textContent = done;
    else {
      // Clipboard access can be refused. Show the text so it can be copied by hand.
      status.replaceChildren(
        h('textarea', { readonly: true, rows: '4', 'aria-label': 'Copy this' }, text),
      );
    }
  };
  const download = async (): Promise<void> => {
    const url = URL.createObjectURL(await cardBlob(card));
    const anchor = h('a', {
      href: url,
      download: `american-dream-${state.cityId}-day-${card.dayCount}.png`,
    });
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    status.textContent = 'Card saved to your downloads.';
  };
  return h(
    'main',
    { class: 'result' },
    h('h1', null, ending!.title),
    h('p', { class: 'result-text' }, ending!.text),
    canvas,
    goOn &&
      h(
        'div',
        { class: 'result-actions go-on' },
        h('button', { type: 'button', class: 'primary', onClick: goOn }, 'Keep playing this life'),
        h(
          'p',
          { class: 'panel-note' },
          'The five years are counted. The city goes on for as long as you like.',
        ),
      ),
    h(
      'div',
      { class: 'result-actions' },
      h(
        'button',
        { type: 'button', class: 'primary', onClick: () => void download() },
        'Download card',
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'secondary',
          onClick: () => void copy(shareText(card, link), 'Text copied.'),
        },
        'Copy text',
      ),
      !window.desktop &&
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onClick: () => void copy(link, 'Link copied. It starts this same run.'),
          },
          'Copy link to this run',
        ),
    ),
    status,
    h('h2', null, 'Why it went this way'),
    h('ul', { class: 'causes' }, ...ending!.causes.map((cause) => h('li', null, cause))),
    missed && h('p', { class: 'result-text' }, missed),
    endingsList(found),
    h(
      'div',
      { class: 'result-actions' },
      h(
        'button',
        { type: 'button', class: 'secondary', onClick: () => again(true) },
        'Try this same run again',
      ),
      h(
        'button',
        { type: 'button', class: 'secondary', onClick: () => again(false) },
        'Start a new run',
      ),
    ),
  );
}
