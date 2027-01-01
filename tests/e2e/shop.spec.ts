/** Buying things: in the mall, for real money, and selling them again. */
import { expect, test } from '@playwright/test';
import { noSideScroll, showList, startRun, state, watchErrors } from './helpers.ts';

test('the mall sells what you can pay for, and the loan shop buys it back', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await showList(page);
  await page.evaluate(() => {
    const now = window.__session.state as unknown as { hour: number; finance: { cash: number } };
    now.hour = 36;
    now.finance.cash = 20_000;
    window.__session.dispatch({ type: 'travel', place: 'mall' });
  });
  await page.getByRole('button', { name: 'See what is for sale' }).click();
  const shop = page.locator('dialog[open]');
  await expect(shop).toContainText('You have $200');
  await noSideScroll(page, 'shop');
  await shop.getByRole('button', { name: 'Hobbies' }).click();
  await shop.locator('button.action').filter({ hasText: 'Paint set' }).click();
  expect((await state(page)).player.things).toEqual({ paints: 1 });
  expect((await state(page)).finance.cash).toBeLessThan(17_000);
  await expect(shop.locator('button.action').filter({ hasText: 'Paint set' })).toContainText(
    'You have 1',
  );
  // Too dear, and furniture without a home: both say why.
  await expect(shop.locator('button.action').filter({ hasText: 'Telescope' })).toContainText(
    'Not enough money',
  );
  await shop.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(shop.locator('button.action').filter({ hasText: 'Reading lamp' })).toContainText(
    'place of your own',
  );
  await page.keyboard.press('Escape');

  await page.evaluate(() => window.__session.dispatch({ type: 'travel', place: 'loan_shop' }));
  const before = (await state(page)).finance.cash;
  await page.getByRole('button', { name: 'Sell your things' }).click();
  await shop.locator('button.action').filter({ hasText: 'Paint set' }).click();
  expect((await state(page)).player.things).toEqual({});
  expect((await state(page)).finance.cash).toBeGreaterThan(before);
  expect(errors).toEqual([]);
});
