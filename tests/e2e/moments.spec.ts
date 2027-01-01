/** Getting paid, losing a place in the line, waking up, and looking for work. */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '../../src/sim/core/types.ts';
import { answerEvent, LIGHT, noSideScroll, startRun, watchErrors } from './helpers.ts';

test.use(LIGHT);

const noEvents = (page: Page) =>
  page.evaluate(() => {
    (window.__session.state as GameState).events.pending = null;
  });

test('pay is announced large, and the night ends with how the day went', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await page.evaluate(() => window.__session.dispatch({ type: 'gig', gig: 'collect_cans' }));
  await page.evaluate(() => window.__session.finishActivity());
  const banner = page.locator('.banner');
  await expect(banner).toContainText('Your first money');
  await expect(banner.locator('.banner-sum')).toHaveText(/^\+\$\d/);
  // It stays until a press anywhere, and that press does nothing else.
  await expect(banner).toContainText('anywhere to close');
  await page.mouse.click(5, 5);
  await expect(banner).toHaveCount(0);
  const cash = await page.evaluate(() => window.__session.state.finance.cash);
  await expect(page.locator('.hud-amount')).toContainText(String(Math.floor(cash / 100)));
  await noEvents(page);

  await page.evaluate(() => {
    (window.__session.state as GameState).hour = 22;
    window.__session.dispatch({ type: 'sleep', where: 'rough' });
    window.__session.finishActivity();
  });
  const recap = page.locator('dialog.day-over');
  for (let i = 0; i < 3 && !(await recap.isVisible()); i++) {
    const event = page.locator('dialog.triplicate');
    if (!(await event.isVisible())) break;
    await event.locator('button.action:not([aria-disabled])').first().click();
    const carryOn = event.getByRole('button', { name: 'Carry on' });
    if (await carryOn.isVisible()) await carryOn.click();
  }
  await expect(recap).toContainText('Day 1 is over');
  await expect(recap).toContainText('What nearly went wrong');
  await expect(recap).toContainText('Coming up');
  await expect(recap.locator('.recap-sum')).toHaveText(/^\$[1-9]/);
  await noSideScroll(page, 'recap');
  await recap.getByRole('button', { name: 'Get up' }).click();
  await expect(recap).toBeHidden();
  expect(errors).toEqual([]);
});

test('waiting can be made longer while waiting', async ({ page }) => {
  await startRun(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.evaluate(() => window.__session.dispatch({ type: 'wait', hours: 1 }));
  const longer = page.getByRole('button', { name: 'Wait an hour more' });
  await longer.click();
  await longer.click();
  await expect(page.locator('.panel')).toContainText('3 hours left');
});

test('the job list starts short, and says what each job asks for', async ({ page }) => {
  await startRun(page);
  await answerEvent(page);
  await page.locator('button.work').click();
  const list = page.getByRole('dialog', { name: 'Find work' });
  await expect(list).toBeVisible();
  await noSideScroll(page, 'find work');
  const cards = list.locator('button.action:visible');
  expect(await cards.count()).toBeLessThan(40);
  await expect(list.locator('.job-need.missing').first()).toBeAttached();
  await list.getByText(/^Jobs to work towards/).click();
  expect(await list.locator('.job:visible').count()).toBeGreaterThan(20);
});
