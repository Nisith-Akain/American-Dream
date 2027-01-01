/** Checks run inside the page over whatever is on screen. */
import type { Page } from '@playwright/test';

/** Anything on screen, or read out, that looks like a programming slip. */
export const badText = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const spoken = [...document.querySelectorAll('[aria-label], [title], [placeholder]')].flatMap(
      (el) => ['aria-label', 'title', 'placeholder'].map((name) => el.getAttribute(name) ?? ''),
    );
    const all = [document.body.innerText, ...spoken].join('\n');
    return all
      .split('\n')
      .filter((line) => /TODO|undefined|\bNaN\b|\[object|\{[A-Za-z_]+\}/.test(line));
  });

/** Visible text with less than 4.5:1 contrast against what is behind it. */
export const faintText = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    type Rgba = [number, number, number, number];
    const parse = (css: string): Rgba => {
      const [r = 0, g = 0, b = 0, a = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
      // color-mix() computes to color(srgb r g b / a), with channels from 0 to 1.
      const scale = css.startsWith('color(srgb') ? 255 : 1;
      return [r * scale, g * scale, b * scale, a];
    };
    const over = (top: Rgba, under: Rgba): Rgba => [
      top[0] * top[3] + under[0] * (1 - top[3]),
      top[1] * top[3] + under[1] * (1 - top[3]),
      top[2] * top[3] + under[2] * (1 - top[3]),
      1,
    ];
    const behind = (el: Element | null): Rgba => {
      if (!el) return [255, 255, 255, 1];
      const colour = parse(getComputedStyle(el).backgroundColor);
      return colour[3] === 1 ? colour : over(colour, behind(el.parentElement));
    };
    const light = ([r, g, b]: Rgba): number => {
      const channel = (v: number): number =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
    const faint = new Set<string>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent?.trim();
      const el = walker.currentNode.parentElement;
      if (!text || !el || el.closest('.visually-hidden, option')) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const under = behind(el);
      const a = light(over(parse(getComputedStyle(el).color), under));
      const b = light(under);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 4.5)
        faint.add(`${ratio.toFixed(2)} ${el.className || el.tagName}: ${text.slice(0, 40)}`);
    }
    return [...faint];
  });
