/** The player's options, folded into a round button with the player's face on it. */
import { h } from './dom.ts';

export function createFaceMenu<T extends string>(
  face: HTMLElement,
  items: readonly (readonly [string, T])[],
  onPick: (screen: T) => void,
  onOpen: () => void = () => undefined,
): HTMLElement {
  const list = h(
    'div',
    { class: 'face-list', id: 'face-list' },
    ...items.map(([label, screen]) =>
      h(
        'button',
        {
          type: 'button',
          onClick: () => {
            show(false);
            // A window hands the keyboard back to whatever had it, so that is the face.
            button.focus();
            onPick(screen);
          },
        },
        label,
      ),
    ),
  );
  const button = h(
    'button',
    {
      type: 'button',
      class: 'face',
      'aria-label': 'Options',
      'aria-controls': 'face-list',
      onClick: () => show(list.hidden !== false),
    },
    h('span', { class: 'face-picture' }, face),
    h('span', { class: 'face-tag', 'aria-hidden': 'true' }, 'Options'),
  );
  const nav = h('nav', { class: 'controls', 'aria-label': 'Options' }, list, button);
  const outside = (event: Event): void => {
    if (!nav.contains(event.target as Node)) show(false);
  };
  function show(open: boolean): void {
    list.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      document.addEventListener('pointerdown', outside, true);
      onOpen();
    } else document.removeEventListener('pointerdown', outside, true);
  }
  nav.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || list.hidden) return;
    event.stopPropagation();
    show(false);
    button.focus();
  });
  show(false);
  return nav;
}
