/** Out of a job and out of a home, each after a question. */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '../../src/sim/core/types.ts';
import { noSideScroll, openWindow, startRun, state, watchErrors } from './helpers.ts';

/** Midmorning, rich enough for any home, and with a job. */
async function settled(page: Page): Promise<void> {
  await startRun(page);
  await page.evaluate(() => {
    const now = window.__session.state as GameState;
    now.hour = 34;
    now.player.items.push('id_card');
    Object.assign(now.finance, { hasBank: true, bank: 200_000_000, credit: 800 });
    now.player.job = {
      ...{
        id: window.__session.data.jobs[0]!.id,
        hourlyWage: 1500,
        performance: 60,
        daysWorked: 3,
        warnings: 0,
      },
      ...{ unpaidGross: 0, lastShiftDay: -1 },
    } as unknown as NonNullable<GameState['player']['job']>;
  });
}
const question = (page: Page, name: RegExp) => page.getByRole('dialog', { name });

test('quitting a job asks first, from the jobs window', async ({ page }, info) => {
  const errors = watchErrors(page);
  await settled(page);
  await page.evaluate(() => window.__session.dispatch({ type: 'travel', place: 'park' }));
  await page.locator('.work').click();
  await page.screenshot({ path: info.outputPath('jobs.png') });
  await page.getByRole('button', { name: /^Quit:/ }).click();
  await expect(question(page, /^Quit as/)).toContainText('a week before tax');
  await noSideScroll(page, 'quit');
  await page.screenshot({ path: info.outputPath('quit.png') });
  await page.getByRole('button', { name: 'Keep the job' }).click();
  expect((await state(page)).player.job).not.toBeNull();
  await page.getByRole('button', { name: /^Quit:/ }).click();
  await page.getByRole('button', { name: 'Quit the job' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect((await state(page)).player.job).toBeNull();
  await expect(page.locator('.work')).toContainText('Find work');
  expect(errors).toEqual([]);
});

test('moving out of a rented home stops the rent', async ({ page }, info) => {
  await settled(page);
  await page.evaluate(() => {
    window.__session.dispatch({ type: 'travel', place: 'apartments' });
    window.__session.dispatch({ type: 'rent', housing: 'studio' });
    (window.__session.state as GameState).player.activity = null;
  });
  expect((await state(page)).player.housing.id).toBe('studio');
  await openWindow(page, 'You');
  const move = page.getByRole('button', { name: 'Move out: your home' });
  await move.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('you.png') });
  await move.click();
  await expect(question(page, /^Leave/)).toContainText('You stop paying');
  await page.screenshot({ path: info.outputPath('move.png') });
  await page.getByRole('button', { name: 'Stay' }).click();
  expect((await state(page)).player.housing.id).toBe('studio');
  await move.click();
  await page.getByRole('button', { name: 'Move out', exact: true }).click();
  expect((await state(page)).player.housing).toMatchObject({ id: 'street', rent: 0 });
});

test('a home can be sold from the banking app, even while standing in it', async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  await settled(page);
  await page.evaluate(() => {
    const session = window.__session;
    const now = session.state as GameState;
    session.dispatch({ type: 'travel', place: 'realty' });
    for (const { id } of session.data.homes) {
      if (now.player.housing.id === 'owned') break;
      session.dispatch({ type: 'buy_home', home: id, down: 20 });
    }
    now.player.activity = null;
    session.dispatch({ type: 'travel', place: 'home' });
  });
  await page.waitForFunction(() => window.__city.room()?.place === 'home');
  await openWindow(page, 'Banking app');
  await page.getByRole('button', { name: 'Debts' }).click();
  await page.screenshot({ path: info.outputPath('bank.png') });
  await page.getByRole('button', { name: 'Sell the home: your home' }).click();
  await expect(question(page, /^Sell your home/)).toContainText('after 6% in costs');
  await noSideScroll(page, 'sell');
  await page.screenshot({ path: info.outputPath('sell.png') });
  await page.getByRole('button', { name: 'Sell the home', exact: true }).click();
  const after = await state(page);
  expect(after.player.housing.id).toBe('street');
  expect(after.finance.debts.filter((debt) => debt.kind === 'mortgage')).toEqual([]);
  // Their own living room is somebody else's now.
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('after.png') });
  await expect.poll(() => page.evaluate(() => window.__city.room())).toBeNull();
  await expect(page.locator('.panel-title')).toHaveText('On the street');
  await page.screenshot({ path: info.outputPath('after.png') });
  // And the life that was saved there opens again.
  await page.evaluate(() => window.__session.save());
  await page.reload();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.waitForFunction(() => window.__city.self() != null);
  await expect.poll(() => page.evaluate(() => window.__city.room())).toBeNull();
  expect(errors).toEqual([]);
});
