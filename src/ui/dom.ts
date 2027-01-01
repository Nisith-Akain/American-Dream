type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

/** Builds an element. Text is always inserted as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props | null = null,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === 'class') el.className = String(value);
    else if (key in el && typeof value !== 'string') {
      (el as unknown as Record<string, unknown>)[key] = value;
    } else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}
export function append(el: Element, children: (Child | Child[])[]): void {
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'number' ? String(child) : child);
  }
}

/** Replaces the contents, keeping keyboard focus on the element with the same data-key. */
export function refill(el: HTMLElement, ...children: (Child | Child[])[]): void {
  const focused = document.activeElement;
  const key = el.contains(focused) ? (focused as HTMLElement).dataset['key'] : undefined;
  const { scrollTop } = el;
  el.replaceChildren();
  append(el, children);
  el.scrollTop = scrollTop;
  if (key !== undefined) {
    const again = el.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    (again ?? el.querySelector<HTMLElement>('button:not([disabled])'))?.focus({
      preventScroll: true,
    });
  }
}

// -------------------------------------------------------------------- tooltips

type Explain = () => (Child | Child[])[] | string;
const explanations = new WeakMap<Element, Explain>();
let bubble: HTMLElement | null = null;
let shownFor: Element | null = null;

/** Hovering, focusing or tapping `el` shows an explanation, worked out at that moment. */
export function explain<T extends HTMLElement>(el: T, content: Explain): T {
  explanations.set(el, content);
  el.setAttribute('aria-describedby', 'explanation');
  return el;
}
function show(el: Element): void {
  const content = explanations.get(el);
  if (!content || !bubble) return;
  shownFor = el;
  const parts = content();
  bubble.replaceChildren();
  append(bubble, typeof parts === 'string' ? [parts] : parts);
  bubble.hidden = false;
  const at = el.getBoundingClientRect();
  const { width, height } = bubble.getBoundingClientRect();
  const left = Math.max(8, Math.min(at.left, window.innerWidth - width - 8));
  const below = at.bottom + 8;
  const top = below + height > window.innerHeight - 8 ? Math.max(8, at.top - height - 8) : below;
  bubble.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}
export function hideExplanation(): void {
  shownFor = null;
  if (bubble) bubble.hidden = true;
}
export function installExplanations(root: HTMLElement): void {
  bubble = h('div', { class: 'explanation', id: 'explanation', role: 'tooltip', hidden: true });
  root.append(bubble);
  const target = (event: Event): Element | null => {
    let el = event.target instanceof Element ? event.target : null;
    while (el && !explanations.has(el)) el = el.parentElement;
    return el;
  };
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const el = target(event);
    if (el) show(el);
    else if (shownFor && !shownFor.contains(document.activeElement)) hideExplanation();
  });
  document.addEventListener('focusin', (event) => {
    const el = target(event);
    if (el && (event.target as Element).matches(':focus-visible')) show(el);
    else hideExplanation();
  });
  document.addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'touch') return;
    const el = target(event);
    if (el && el !== shownFor && el.hasAttribute('data-tap')) setTimeout(() => show(el), 0);
    else hideExplanation();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideExplanation();
  });
}
