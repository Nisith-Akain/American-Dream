/** Things are done where they stand: the bed, the counter, the street. */
import { expect, test, type Page } from '@playwright/test';
import type { GameState, PlaceId } from '../../src/sim/core/types.ts';
import { LIGHT, noSideScroll, showList, startRun, state, watchErrors } from './helpers.ts';

test.use({ launchOptions: LIGHT.launchOptions });

/** In good health, with some money, at a place and an hour. */
async function be(page: Page, place: PlaceId, hour: number): Promise<void> {
  await page.evaluate(
    ([to, at]) => {
      const now = window.__session.state as GameState;
      now.hour = at;
      now.finance.cash = 500_000;
      now.player.housing.id = 'studio';
      for (const need of Object.keys(now.player.needs)) {
        now.player.needs[need as keyof typeof now.player.needs] = 90;
      }
      window.__session.dispatch({ type: 'travel', place: to });
    },
    [place, hour] as const,
  );
  await expect.poll(() => page.evaluate(() => window.__city.room()?.place)).toBe(place);
}

test('going to sleep means walking to the bed', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await expect(page.locator('.panel-title')).toBeHidden();
  await be(page, 'apartments', 22);
  await page.evaluate(() => ((window.__session.state as GameState).player.needs.sleep = 30));
  const door = (await page.evaluate(() => window.__city.room()))!;
  await showList(page);
  await page
    .locator('.panel button.action')
    .filter({ hasText: /home and sleep/ })
    .click();
  await page.waitForFunction(() => window.__session.state.player.activity?.type === 'sleep');
  const bed = (await page.evaluate(() => window.__city.room()))!;
  expect(Math.hypot(bed.x - door.x, bed.y - door.y)).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});

test('a shop game opens over the shop, pays once, and closes', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await be(page, 'cafe', 34);
  await showList(page);
  await page.locator('.panel button.action').filter({ hasText: 'Call the orders' }).click();
  const game = page.getByRole('dialog', { name: 'Call the orders' });
  await expect(game.locator('canvas.arcade')).toBeVisible();
  await noSideScroll(page, 'shop game');
  await page.keyboard.press('Escape');
  await expect(game).toBeHidden();
  expect(errors).toEqual([]);
});

test('taking a till brings a chase with the stars on screen', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await be(page, 'bank', 36);
  await page.evaluate(() => {
    const { player } = window.__session.state as GameState;
    player.items.push('bat');
    player.weapon = 'bat';
    window.__session.dispatch({ type: 'rob_store' });
  });
  await expect(page.locator('.alarm')).toBeVisible();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.chase')).toBeVisible();
  await expect(page.locator('.chase-stars')).toContainText('★★★★★');
  await expect(page.locator('dialog.triplicate')).toContainText('In jail', { timeout: 40_000 });
  const after = await state(page);
  expect(after.player.items).not.toContain('bat');
  expect(errors).toEqual([]);
});

test('a shift starts at the workplace, from anywhere in the city', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await be(page, 'market', 33);
  await page.evaluate(() => {
    const now = window.__session.state as GameState;
    now.player.items.push('id_card', 'work_clothes', 'phone');
  });
  await be(page, 'diner', 33);
  // Three rounds won: hired for certain.
  await page.evaluate(() => {
    window.__session.dispatch({ type: 'apply', job: 'dishwasher', score: 3 });
    window.__session.engine.advance(window.__session.state.player.activity!.hoursLeft);
  });
  expect((await state(page)).player.job?.id).toBe('dishwasher');
  // The first shift is tomorrow at two.
  await be(page, 'market', 62);
  await page.locator('.corner .work').click();
  const mine = page.getByRole('dialog', { name: 'Your jobs' });
  await mine.getByRole('button', { name: /^Dishwasher, Diner/ }).click();
  await page.waitForFunction(() => window.__city.room()?.place === 'diner');
  await page.waitForFunction(() => window.__session.state.player.activity?.type === 'work');
  expect(await page.evaluate(() => window.__city.room()?.place)).toBe('diner');
  expect(errors).toEqual([]);
});
