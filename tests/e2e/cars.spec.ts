/** Cars keep going: the player's own, and everyone else's. */
import { expect, test, type Page } from '@playwright/test';
import { LIGHT, startRun, watchErrors } from './helpers.ts';

// Cars and people move here, so only the drawing is made lighter. shop.spec.ts still draws with WebGL.
test.use({ launchOptions: LIGHT.launchOptions });

const traffic = (page: Page) => page.evaluate(() => window.__city.traffic());

/** Noon, with a car of one's own, standing at a place. */
async function withCar(page: Page, place: string): Promise<void> {
  await startRun(page);
  // The page is usable a moment before the map is. A car given earlier than that counts as one the
  // player already had, and stands at the curb.
  await page.waitForFunction(() => {
    try {
      return window.__city.traffic().cars.length > 0;
    } catch {
      return false;
    }
  });
  await page.evaluate((to) => {
    const now = window.__session.state as unknown as {
      hour: number;
      player: { car: object | null };
    };
    now.hour = 36;
    now.player.car = { id: 'sedan', stolen: false, sinceHour: 30 };
    window.__session.dispatch({ type: 'travel', place: to as 'park' });
  }, place);
  await page.waitForTimeout(400);
}

test('a passing car that was stopped drives on', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const errors = watchErrors(page);
  await startRun(page);
  await page.evaluate(() => {
    (window.__session.state as { hour: number }).hour = 36;
    window.__session.dispatch({ type: 'step_out' });
  });
  // Down to the edge of the road, where cars come past.
  await page.keyboard.down('s');
  await page.waitForTimeout(700);
  await page.keyboard.up('s');
  const dialog = page.locator('dialog[open]');
  const canvas = (await page.locator('.stage canvas').boundingBox())!;
  for (let i = 0; i < 150 && !(await dialog.isVisible()); i++) {
    const { cars, player } = await traffic(page);
    const near = cars.find((c) => c.speed !== 0 && Math.hypot(c.x - player.x, c.y - player.y) < 75);
    if (near) await page.mouse.click(canvas.x + near.screenX, canvas.y + near.screenY);
    await page.waitForTimeout(120);
  }
  await expect(dialog).toBeVisible();
  const stopped = (await traffic(page)).cars.findIndex((c) => !c.parked && c.speed === 0);
  expect(stopped).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => (await traffic(page)).cars[stopped]!.speed, { timeout: 6000 })
    .not.toBe(0);
  expect(errors).toEqual([]);
});

test('driving through the park does not end the drive', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await withCar(page, 'park');
  // Someone who has just got a car is already behind the wheel.
  await expect.poll(async () => (await traffic(page)).driving).toBe(true);
  // Out of the park to the east, and back in.
  for (const key of ['d', 'a']) {
    await page.keyboard.down(key);
    for (let i = 0; i < 9; i++) {
      await page.waitForTimeout(150);
      expect((await traffic(page)).driving).toBe(true);
    }
    await page.keyboard.up(key);
  }
});

test('a car out of reach says so', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await withCar(page, 'diner');
  await page.evaluate(() => window.__session.dispatch({ type: 'step_out' }));
  // Out of the door and along the pavement: further down is the park, with a pond in the way.
  await page.keyboard.down('s');
  await page.waitForFunction(() => window.__city.self()?.room === null);
  await page.keyboard.up('s');
  await page.keyboard.down('d');
  // By distance, not by time: a busy computer walks slowly.
  await expect
    .poll(
      async () => {
        const { player, vehicle } = await traffic(page);
        return Math.hypot(player.x - vehicle.x, player.y - vehicle.y);
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(140);
  await page.keyboard.up('d');
  // E is for whoever or whatever is closest, so step away from passers-by and parked cars.
  // A slow first answer leaves more than one copy on the next try.
  const note = page.locator('.toasts').getByText('Your car is about').first();
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toBeHidden();
    await page.keyboard.down('d');
    await expect.poll(async () => (await traffic(page)).near, { intervals: [50] }).toBeNull();
    await page.keyboard.up('d');
    await page.keyboard.press('e');
    await expect(note).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
});

test('no car on the road stands still for long, up and down included', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const errors = watchErrors(page);
  await startRun(page);
  await page.evaluate(() => {
    (window.__session.state as { hour: number }).hour = 36;
    window.__session.dispatch({ type: 'step_out' });
  });
  await expect.poll(async () => (await traffic(page)).cars.length).toBeGreaterThan(0);
  const stillFor: number[] = [];
  let last = (await traffic(page)).cars;
  let since = Date.now();
  let longest = 0;
  for (const end = since + 15_000; Date.now() < end;) {
    await page.waitForTimeout(500);
    const { cars } = await traffic(page);
    const now = Date.now();
    cars.forEach((car, i) => {
      const moved = car.x !== last[i]!.x || car.y !== last[i]!.y;
      stillFor[i] = car.parked || moved ? 0 : (stillFor[i] ?? 0) + now - since;
      longest = Math.max(longest, stillFor[i]!);
    });
    last = cars;
    since = now;
  }
  expect(longest).toBeLessThan(6000);
  expect(errors).toEqual([]);
});
