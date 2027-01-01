import type { City, National } from '../../data/schemas/index.ts';
import type { Cents } from '../core/types.ts';

/** Federal income tax for a year, single filer, in cents. The top modelled bracket is 24%. */
export function federalTax(yearly: Cents, { tax }: National): Cents {
  let left = Math.max(0, yearly - tax.standardDeduction.value * 100);
  let owed = 0;
  let floor = 0;
  for (const [top, rate] of [
    [tax.bracket10Top.value * 100, 0.1],
    [tax.bracket12Top.value * 100, 0.12],
    [tax.bracket22Top.value * 100, 0.22],
    [Infinity, 0.24],
  ] as const) {
    const slice = Math.min(left, top - floor);
    owed += slice * rate;
    left -= slice;
    floor = top;
    if (left <= 0) break;
  }
  return Math.round(owed);
}

/** Tax withheld from one week of gross pay. */
export function weeklyWithholding(gross: Cents, city: City, national: National): Cents {
  const federal = federalTax(gross * 52, national) / 52;
  const flat =
    (national.tax.ficaEmployee.value + city.tax.stateIncome.value + city.tax.localIncome.value) /
    100;
  return Math.round(federal + gross * flat);
}
