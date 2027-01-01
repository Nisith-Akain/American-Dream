import { expect, it } from 'vitest';
import { readAmount } from './amount.ts';

it('reads what people type for money, to the cent', () => {
  const read = ['100', '$1,250.50', ' 19.99 ', '0.1', '5.', '1,000,000'].map(readAmount);
  expect(read).toEqual([10_000, 125_050, 1999, 10, 500, 100_000_000]);
});
it('takes nothing that is not clearly a sum', () => {
  for (const text of ['', '0', '-5', '1e9', '12,34', 'all', '1.234', '.', '9'.repeat(20)]) {
    expect(readAmount(text), text).toBeNull();
  }
});
