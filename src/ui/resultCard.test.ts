import { describe, expect, it } from 'vitest';
import { PALETTE } from '../game/palette.ts';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  LAYOUT,
  chartGeometry,
  fitText,
  headline,
  shareText,
  wrap,
  type Box,
  type CardData,
  type Measure,
} from './resultCard.ts';

const measure: Measure = (text, size) => text.length * size * 0.6;

const data: CardData = {
  title: 'Evicted',
  dayCount: 212,
  cityName: 'Phoenix',
  playerName: 'Sam',
  netWorth: -341000,
  history: [],
  definingMoment: 'Lost the flat.',
  seed: 'abc123',
};

describe('headline and share text', () => {
  it('matches the spec example', () => {
    expect(headline(data)).toBe('Day 212. Evicted in Phoenix. Net worth: -$3,410.');
  });

  it('includes the moment and the link', () => {
    expect(shareText(data, 'https://x.test/?s=abc123')).toBe(
      `${headline(data)}\n"Lost the flat."\nPlay the same seed: https://x.test/?s=abc123`,
    );
    expect(shareText({ ...data, definingMoment: ' ' }, 'l')).not.toContain('"');
  });
});

describe('layout', () => {
  const boxes = Object.entries(LAYOUT) as [string, Box][];

  it('keeps every region on the card and apart from the others', () => {
    for (const [name, box] of boxes) {
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(CARD_WIDTH);
      expect(box.y + box.height, name).toBeLessThanOrEqual(CARD_HEIGHT);
    }
    for (const [i, [an, a]] of boxes.entries()) {
      for (const [bn, b] of boxes.slice(i + 1)) {
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart, `${an} and ${bn}`).toBe(true);
      }
    }
  });

  it('wraps on words and splits only words that cannot fit', () => {
    expect(wrap('one two three', 10, 50, measure)).toEqual(['one two', 'three']);
    expect(wrap('abcdefghij', 10, 30, measure)).toEqual(['abcde', 'fghij']);
    expect(wrap('', 10, 30, measure)).toEqual([]);
  });

  it('evens out wrapped lines so no word is stranded', () => {
    const box = { x: 0, y: 0, width: 120, height: 100 };
    const options = { maxLines: 2, maxSize: 10, minSize: 10, leading: 1.2 };
    // Greedy wrapping would give "aaaa bbbb cccc dddd" and then "eeee" alone.
    expect(fitText('aaaa bbbb cccc dddd eeee', box, options, measure).lines).toEqual([
      'aaaa bbbb cccc',
      'dddd eeee',
    ]);
  });

  it('shrinks long text until it fits, then cuts it', () => {
    const box = { x: 0, y: 0, width: 600, height: 100 };
    const options = { maxLines: 2, maxSize: 80, minSize: 20, leading: 1.2 };
    for (const text of ['Rich', 'Paycheck to Paycheck', 'word '.repeat(200), 'x'.repeat(500)]) {
      const fitted = fitText(text, box, options, measure);
      expect(fitted.size).toBeGreaterThanOrEqual(20);
      expect(fitted.lines.length).toBeLessThanOrEqual(2);
      expect(fitted.lines.length * fitted.lineHeight).toBeLessThanOrEqual(box.height);
      for (const line of fitted.lines) {
        expect(measure(line, fitted.size)).toBeLessThanOrEqual(box.width);
      }
    }
    expect(fitText('Rich', box, options, measure).size).toBe(80);
    expect(fitText('word '.repeat(200), box, options, measure).lines.at(-1)).toMatch(/…$/);
  });
});

describe('chart', () => {
  const box = { x: 10, y: 20, width: 100, height: 50 };
  const inside = (y: number): boolean => y >= box.y && y <= box.y + box.height;

  it('handles no points, one point and flat lines', () => {
    expect(chartGeometry([], box)).toEqual({ points: [], zeroY: 45 });
    expect(chartGeometry([{ day: 3, value: 0 }], box).points).toEqual([{ x: 60, y: 45 }]);
    const flat = chartGeometry(
      [
        { day: 1, value: 500 },
        { day: 9, value: 500 },
      ],
      box,
    );
    expect(flat.points).toEqual([
      { x: 10, y: 20 },
      { x: 110, y: 20 },
    ]);
    expect(flat.zeroY).toBe(70);
  });

  it('keeps zero and every point in the box, even for large debts and fortunes', () => {
    const chart = chartGeometry(
      [
        { day: 1, value: -900_000_00 },
        { day: 500, value: 4_000_000_00 },
      ],
      box,
    );
    expect(inside(chart.zeroY)).toBe(true);
    expect(chart.points.every((point) => inside(point.y))).toBe(true);
  });
});

describe('contrast', () => {
  const luminance = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };

  it('is at least 4.5:1 for every text colour on both backgrounds', () => {
    for (const back of [PALETTE.night, PALETTE.ink]) {
      for (const text of [PALETTE.paper, PALETTE.mist, PALETTE.gold, PALETTE.mint, PALETTE.rose]) {
        const ratio = (luminance(text) + 0.05) / (luminance(back) + 0.05);
        expect(ratio, `${text} on ${back}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
