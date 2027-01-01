import { describe, expect, it } from 'vitest';
import { loadGameDataFromDisk } from '../../tools/loadData.ts';
import { citySchema, figureSchema, nationalSchema, WAGE_KEYS } from '../data/schemas/index.ts';
import { balanceChanges, FIGURES, formatFigure, sourcesModel } from './sources.ts';

const data = loadGameDataFromDisk();
const labelled = FIGURES.flatMap(([, figures]) => Object.keys(figures));

/** Every path in a schema that holds a figure. */
function figurePaths(shape: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(shape).flatMap(([key, part]) => {
    if (part === figureSchema) return [prefix + key];
    const inner = (part as { shape?: Record<string, unknown> }).shape;
    return inner ? figurePaths(inner, `${prefix}${key}.`) : [];
  });
}

describe('the sources screen', () => {
  const paths = [...figurePaths(citySchema.shape), ...figurePaths(nationalSchema.shape)];

  it('has a plain name for every figure the schemas allow, and no others', () => {
    expect(paths.length).toBeGreaterThan(WAGE_KEYS.length);
    expect([...labelled].sort()).toEqual([...paths].sort());
  });

  it.each(Object.keys(data.cities))('shows every figure for %s once', (cityId) => {
    const { groups, summary } = sourcesModel(data, cityId);
    const figures = groups.flatMap((g) => g.figures);
    expect(figures).toHaveLength(paths.length);
    const sourced = figures.filter((f) => f.source !== null);
    expect(summary.startsWith(`${sourced.length} of ${figures.length} `)).toBe(true);
    for (const f of figures) {
      expect(`${f.label} ${f.value}`, f.label).not.toMatch(/_|undefined|NaN/);
      if (f.source) expect(f.source.url).toContain(f.source.host);
      else expect(f.note, f.label).not.toBe('');
    }
  });

  it('writes values with their units', () => {
    const figure = (value: number, unit: string) =>
      formatFigure({ value, unit, sourceUrl: null, sourceDate: null, isEstimate: true });
    expect(figure(1390, 'usd_per_month')).toBe('$1,390 a month');
    expect(figure(15.15, 'usd_per_hour')).toBe('$15.15 an hour');
    expect(figure(0.1, 'usd_per_container')).toBe('$0.10 each');
    expect(figure(1.98, 'percent')).toBe('1.98%');
  });

  it('reads the game changes from the balance file', () => {
    const balance = structuredClone(data.balance);
    balance.work.wageShareOfMedian = 0.5;
    expect(balanceChanges(balance).join(' ')).toContain('50% of the local typical wage');
    expect(balanceChanges(data.balance).join(' ')).not.toMatch(/_|undefined|NaN/);
  });
});
