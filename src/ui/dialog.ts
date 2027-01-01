import { h, hideExplanation } from './dom.ts';

export interface DialogOptions {
  title: string;
  /** Extra class for the window's look. */
  look?: string;
  /** False for windows that need an answer. */
  closable?: boolean;
  onClose?: () => void;
}
const stack: { el: HTMLDialogElement; close: () => void }[] = [];
export const dialogOpen = (): boolean => stack.length > 0;
let changed: () => void = () => undefined;
/** The explanation bubble has to sit inside the top window to be seen over it. */
function placeBubble(): void {
  const bubble = document.getElementById('explanation');
  if (bubble) (stack.at(-1)?.el ?? document.getElementById('app')!).append(bubble);
}
export const onDialogs = (listener: () => void): void => {
  changed = listener;
};

/** A modal window. Focus stays inside, Escape closes it, and focus returns where it was. */
export function openDialog(body: Node, options: DialogOptions): () => void {
  const { title, look = '', closable = true } = options;
  const before = document.activeElement as HTMLElement | null;
  const heading = h('h2', { id: `dialog-${stack.length}`, tabIndex: -1 }, title);
  const el = h('dialog', { class: `sheet ${look}`, 'aria-labelledby': heading.id });
  const close = (): void => {
    const index = stack.findIndex((entry) => entry.el === el);
    if (index < 0) return;
    stack.splice(index, 1);
    hideExplanation();
    placeBubble();
    el.close();
    el.remove();
    // What was focused may have been redrawn in the meantime.
    const next = before?.isConnected ? before : document.querySelector<HTMLElement>('.panel-title');
    next?.focus({ preventScroll: true });
    options.onClose?.();
    changed();
  };
  el.append(
    h(
      'div',
      { class: 'sheet-head' },
      heading,
      closable &&
        h(
          'button',
          { type: 'button', class: 'close', onClick: close, 'aria-label': `Close ${title}` },
          'Close',
        ),
    ),
    h('div', { class: 'sheet-body' }, body),
  );
  el.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (closable) close();
  });
  el.addEventListener('click', (event) => {
    if (closable && event.target === el) close();
  });
  document.getElementById('app')!.append(el);
  stack.push({ el, close });
  hideExplanation();
  el.showModal();
  heading.focus({ preventScroll: true });
  placeBubble();
  changed();
  return close;
}
export function closeAllDialogs(): void {
  for (const entry of [...stack].reverse()) entry.close();
}
