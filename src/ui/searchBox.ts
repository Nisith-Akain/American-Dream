/** A box to type in, with the best answers under it. Used on the street and on the city map. */
import { h } from './dom.ts';
import type { Hit } from './find.ts';

export interface SearchBoxOptions {
  id: string;
  label: string;
  placeholder: string;
  /** Answers to what is typed. With nothing typed: good ideas. */
  answers(typed: string): Hit[];
  pick(hit: Hit): void;
}

export function searchBox(options: SearchBoxOptions): HTMLElement {
  const { id, label, placeholder } = options;
  let hits: Hit[] = [];
  let marked = 0;
  const list = h('ul', {
    id: `${id}-list`,
    class: 'find-list',
    role: 'listbox',
    'aria-label': label,
  });
  const none = h('p', { class: 'find-none', role: 'status' });
  const input = h('input', {
    id,
    type: 'search',
    class: 'find-input',
    role: 'combobox',
    placeholder,
    'aria-label': label,
    'aria-expanded': 'false',
    'aria-controls': list.id,
    'aria-autocomplete': 'list',
    autocomplete: 'off',
    spellcheck: 'false',
    enterkeyhint: 'go',
  });
  const drop = h('div', { class: 'find-drop', hidden: true }, list, none);

  const show = (open: boolean): void => {
    drop.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
  };
  const mark = (index: number): void => {
    marked = index;
    [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === index)));
    const now = list.children[index];
    if (now) input.setAttribute('aria-activedescendant', now.id);
    else input.removeAttribute('aria-activedescendant');
    now?.scrollIntoView({ block: 'nearest' });
  };
  const pick = (hit: Hit | undefined): void => {
    if (!hit) return;
    input.value = '';
    show(false);
    input.blur();
    options.pick(hit);
  };
  const refresh = (): void => {
    hits = options.answers(input.value);
    list.replaceChildren(
      ...hits.map((hit, i) => {
        const row = h(
          'li',
          { id: `${id}-${i}`, class: 'find-hit', role: 'option', 'data-key': hit.key },
          h('span', { class: 'find-name' }, hit.label),
          h('span', { class: 'find-note' }, hit.note),
        );
        // Before the box loses focus, which would close the list under the finger.
        row.addEventListener('pointerdown', (event) => event.preventDefault());
        row.addEventListener('click', () => pick(hits[i]));
        return row;
      }),
    );
    none.textContent =
      hits.length === 0 && input.value.trim() !== ''
        ? `Nothing called "${input.value.trim()}". Try food, doctor, job or car.`
        : '';
    show(hits.length > 0 || none.textContent !== '');
    mark(0);
  };
  const root = h('div', { class: 'find', role: 'search' }, input, drop);
  // The map keeps a press on it from moving the focus, so the box has to let go by itself.
  const outside = (event: PointerEvent): void => {
    if (root.isConnected && root.contains(event.target as Node)) return;
    document.removeEventListener('pointerdown', outside, true);
    input.blur();
  };
  input.addEventListener('focus', () => {
    // Each search starts empty: what was typed last time would run into the new words.
    input.value = '';
    document.addEventListener('pointerdown', outside, true);
    refresh();
  });
  input.addEventListener('input', refresh);
  input.addEventListener('blur', () => {
    document.removeEventListener('pointerdown', outside, true);
    show(false);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (hits.length > 0) {
        mark((marked + (event.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(hits[marked]);
    } else if (event.key === 'Escape') {
      // Closes the list, not the window it may be in.
      event.preventDefault();
      event.stopPropagation();
      input.value = '';
      input.blur();
    }
  });
  return root;
}
