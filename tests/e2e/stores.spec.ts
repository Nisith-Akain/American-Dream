/** What money can do: stores, the city's economy, the finest cars, and time after the five years. */
import { expect, test, type Page } from '@playwright/test';
import { LIGHT, noSideScroll, openWindow, startRun, state, use, watchErrors } from './helpers.ts';

test.use(LIGHT);

/** A run that has gone very well. */
async function rich(page: Page, dollars = 5_000_000): Promise<void> {
  await startRun(page);
  await page.waitForFunction(() => window.__city);
  await page.evaluate((money) => {
    const { state: now } = window.__session as unknown as {
      state: Awaited<ReturnType<typeof state>>;
    };
    now.hour = 24 * 400 + 12;
    now.finance.hasBank = true;
    now.finance.bank = money * 100;
    now.finance.credit = 760;
    now.player.items.push('id_card', 'phone', 'work_clothes');
    Object.assign(now.player.housing, { id: 'owned', homeId: 'condo' });
    window.__session.dispatch({ type: 'travel', place: 'cafe' });
  }, dollars);
  await expect(page.locator('.panel-title')).toHaveText('Cafe');
}

test('the store you stand in can be bought, run and sold', async ({ page }, info) => {
  const hand = info.project.name === 'phone' ? 'taps' : 'mouse';
  const errors = watchErrors(page);
  await rich(page);
  await use(page, hand, page.locator('.panel').getByRole('button', { name: /Buy this store/ }));
  const dialog = page.getByRole('dialog', { name: 'Stores' });
  // The one the player came for is open already.
  const cafe = dialog.locator('[data-key="buy-cafe"]');
  await use(page, hand, cafe.getByRole('button', { name: /Pay 30% now/ }));
  expect((await state(page)).player.stores['cafe']).toBeDefined();
  const mine = dialog.locator('[data-key="own-cafe"]');
  await use(page, hand, mine.getByRole('group', { name: 'Pay' }).getByText('Good'));
  await use(page, hand, mine.getByRole('group', { name: 'Prices' }).getByText('High'));
  expect((await state(page)).player.stores['cafe']).toMatchObject({ pay: 'good', price: 'high' });
  await expect(
    mine.getByRole('group', { name: 'Pay' }).getByRole('button', { name: 'Good' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await noSideScroll(page, 'stores');
  // Selling takes two presses, so that no slip of the finger costs a store.
  await use(page, hand, mine.getByText('Sell this store'));
  await use(page, hand, mine.getByRole('button', { name: /Sell it/ }));
  const after = await state(page);
  expect(after.player.stores).toEqual({});
  expect(after.finance.debts).toEqual([]);
  expect(errors).toEqual([]);
});

test('the city can be pushed, and says who did it', async ({ page }, info) => {
  const hand = info.project.name === 'phone' ? 'taps' : 'mouse';
  await rich(page);
  await openWindow(page, 'Stores', hand);
  const dialog = page.getByRole('dialog', { name: 'Stores' });
  await expect(dialog.locator('.your-push')).toContainText('nothing yet');
  await use(page, hand, dialog.getByRole('button', { name: /Build affordable flats/ }));
  await expect(dialog.locator('.your-push')).toContainText('Rents -2.2% a month');
  await expect(dialog.locator('.project.running')).toContainText('10 months left');
  expect((await state(page)).economy.headlines.at(-1)!.text).toContain('Sam breaks ground');
});

test('someone with little can look at the stores, and is told what it takes', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  await startRun(page);
  await page.keyboard.press('o');
  const dialog = page.getByRole('dialog', { name: 'Stores' });
  await expect(dialog).toContainText('Owners will talk to you once you are worth');
  await dialog.getByText('Two-chair barber shop').click();
  await expect(dialog).toContainText('Hair grows in every economy');
  await expect(dialog.getByRole('button', { name: /Pay/ })).toHaveCount(0);
  await expect(page.locator('.panel').getByText('Buy this store')).toHaveCount(0);
});

test('a second, finer car goes with the first into the garage', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await rich(page);
  await page.evaluate(() => {
    const { player } = window.__session.state as { player: { car: object | null } };
    player.car = { id: 'sedan', stolen: false, sinceHour: 0, paid: 100_000 };
    window.__session.dispatch({ type: 'travel', place: 'car_lot' });
  });
  await page.getByRole('button', { name: /Look at the cars/ }).click();
  const card = page.locator('.fine-cars .car-card').filter({ hasText: 'Carbon hypercar' });
  await card.getByRole('button').click();
  const won = page.getByRole('dialog', { name: 'Your own car' });
  await expect(won).toContainText('carbon hypercar is yours');
  await page.keyboard.press('Escape');
  const { player } = await state(page);
  expect(player.car?.id).toBe('hypercar');
  expect(player.garage.map((c) => c.id)).toEqual(['sedan']);
  await page.evaluate(() => {
    (window.__session.state as { player: { activity: null } }).player.activity = null;
  });
  await openWindow(page, 'You');
  await page.getByRole('button', { name: /Drive the/ }).click();
  expect((await state(page)).player.garage.map((c) => c.id)).toEqual(['hypercar']);
});

test('life goes on after the five years, for those who want it to', async ({ page }, info) => {
  const hand = info.project.name === 'phone' ? 'taps' : 'mouse';
  const errors = watchErrors(page);
  await rich(page);
  await page.evaluate(() => {
    (window.__session.state as { hour: number }).hour = 24 * 1825 - 1;
    window.__session.engine.advance(1);
  });
  await use(page, hand, page.getByRole('button', { name: 'Keep playing this life' }));
  await expect(page.locator('.panel-title')).toHaveText('Cafe');
  await page.evaluate(() => window.__session.engine.advance(24));
  const now = await state(page);
  expect(now.ending).toBeNull();
  expect(now.hour).toBeGreaterThan(24 * 1825);
  expect(errors).toEqual([]);
});
