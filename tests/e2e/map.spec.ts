/** Getting around: the search box, and the city map. */
import { expect, test } from '@playwright/test';
import { LIGHT, noSideScroll, startRun, watchErrors } from './helpers.ts';

test.use(LIGHT);

test('typing mall takes you to the mall, and typing a thing opens its shelf', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  const box = page.getByRole('combobox', { name: 'Where to?' });
  await box.fill('mall');
  await box.press('Enter');
  await expect(page.locator('.panel-title')).toHaveText('Mall', { timeout: 30_000 });
  await box.fill('bus stop');
  await box.press('Enter');
  await expect(page.locator('.panel-title')).toHaveText('Bus stop', { timeout: 30_000 });
  await box.fill('telescope');
  await box.press('Enter');
  const shop = page.getByRole('dialog', { name: 'Mall' });
  await expect(shop).toBeVisible({ timeout: 30_000 });
  await expect(shop.locator('button.action').filter({ hasText: 'Telescope' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the city map finds a place, and takes you there', async ({ page }, info) => {
  const errors = watchErrors(page);
  await startRun(page);
  const openMap = page.getByRole('button', { name: /^Map/ });
  await openMap.click();
  const map = page.getByRole('dialog', { name: 'City map' });
  await noSideScroll(page, 'city map');
  await map.getByRole('combobox').fill('library');
  await map.getByRole('combobox').press('Enter');
  await expect(map.getByRole('status').first()).toBeAttached();
  await expect(map.locator('.map-what')).toContainText('Library');
  await map.getByRole('button', { name: 'Go there' }).click();
  await expect(map).toBeHidden();
  await page.waitForFunction(() => window.__session.state.player.place === 'library');
  const near = await page.evaluate(() => window.__city.position());

  // Zoomed out, tapping far from the middle picks a building there, and moving the map does not.
  await openMap.click();
  await map.getByRole('button', { name: 'Shops', exact: true }).click();
  for (let i = 0; i < 6; i++) await map.getByRole('button', { name: 'Zoom out' }).click();
  const what = map.locator('.map-what');
  const before = await what.textContent();
  const canvas = (await map.locator('canvas').boundingBox())!;
  const at = (x: number, y: number) =>
    [canvas.x + canvas.width * x, canvas.y + canvas.height * y] as const;
  await page.mouse.move(...at(0.5, 0.5));
  await page.mouse.down();
  await page.mouse.move(...at(0.6, 0.6), { steps: 4 });
  await page.mouse.up();
  expect(await what.textContent()).toBe(before);
  for (let i = 1; i < 30 && (await what.textContent()) === before; i++) {
    await page.mouse.click(...at(0.05 + (i % 6) * 0.03, 0.1 + Math.floor(i / 6) * 0.05));
  }
  expect(await what.textContent()).not.toBe(before);
  await map.getByRole('button', { name: 'Go there' }).click();
  await expect(map).toBeHidden();
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => window.__city.position());
        return Math.hypot(now.x - near.x, now.y - near.y);
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(80);

  // Key letters are only shown where there are keys.
  const hint = page.locator('.stage-tools .key-hint').first();
  if (info.project.name === 'phone') await expect(hint).toBeHidden();
  else await expect(hint).toBeVisible();
  expect(errors).toEqual([]);
});
