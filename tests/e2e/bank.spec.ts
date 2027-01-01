/** The banking app, behind the player's face. */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '../../src/sim/core/types.ts';
import { LIGHT, noSideScroll, openWindow, startRun, state, watchErrors } from './helpers.ts';

test.use(LIGHT);
const finance = async (page: Page) => (await state(page)).finance;

test('without an account the app shows the way to one', async ({ page }) => {
  await startRun(page);
  await openWindow(page, 'Banking app');
  const app = page.getByRole('dialog', { name: 'Banking app' });
  await expect(app).toContainText('You need a state ID first');
  await app.getByRole('button', { name: 'Walk to the bank' }).click();
  await expect(app).toBeHidden();
  await expect.poll(async () => (await state(page)).player.place, { timeout: 25_000 }).toBe('bank');
});

test('money is moved, invested and paid back by typing how much', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await page.evaluate(() => {
    const now = window.__session.state as GameState;
    Object.assign(now.finance, { hasBank: true, cash: 20_000, bank: 500_000 });
    now.player.items.push('phone');
  });
  await openWindow(page, 'Banking app');
  const app = page.getByRole('dialog', { name: 'Banking app' });
  const move = async (what: string, sum: string): Promise<void> => {
    const box = app.getByLabel(`${what}: how much`);
    await box.fill(sum);
    await box.press('Enter');
  };
  await move('Deposit cash', '$150');
  expect(await finance(page)).toMatchObject({ cash: 5000, bank: 515_000 });
  await move('Take out cash', '9,999');
  await expect(app).toContainText('Not that much in the bank.');
  await move('Take out cash', 'lots');
  await expect(app).toContainText('Type a sum');
  await move('Move to savings', '1000.50');
  expect((await finance(page)).savings).toBe(100_050);
  await page.screenshot({ path: test.info().outputPath('accounts.png') });

  await app.getByRole('button', { name: 'Invest', exact: true }).click();
  await move('Invest in the index fund', '250');
  expect((await finance(page)).fundShares).toBeGreaterThan(0);
  const company = app.locator('.bank-stock').first();
  await company.locator('summary').click();
  const name = (await company.locator('summary strong').textContent())!;
  await move(`Buy ${name}`, '1,234.56');
  expect(Object.values((await finance(page)).stocks)[0]!.paid).toBe(123_456);
  await expect(company).toContainText('You put in $1,234.56');
  await noSideScroll(page, 'investing');
  await page.screenshot({ path: test.info().outputPath('invest.png') });
  await app.getByRole('button', { name: `Sell ${name}: all of it` }).click();
  await app.getByRole('button', { name: `Sell ${name}`, exact: true }).click();
  expect((await finance(page)).stocks).toEqual({});

  await app.getByRole('button', { name: 'Debts' }).click();
  await expect(app).toContainText('You owe nobody anything.');
  await app.getByRole('button', { name: 'Activity' }).click();
  await expect(app).toContainText(`Bought ${name} shares`);
  expect(errors).toEqual([]);
});
