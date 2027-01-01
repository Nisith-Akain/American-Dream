/** People in the street who have something to say, somewhere to live, and a temper. */
import { expect, test, type Page } from '@playwright/test';
import { BLOCKS } from '../../src/game/map.ts';
import type { GameState } from '../../src/sim/core/types.ts';
import { LIGHT, startRun, state, watchErrors } from './helpers.ts';

test.use({ launchOptions: LIGHT.launchOptions });

/** In good health at ten in the morning, with somebody a few steps away. */
async function outside(page: Page): Promise<number> {
  await page.evaluate(() => {
    const now = window.__session.state as GameState;
    now.hour = 34;
    for (const need of Object.keys(now.player.needs)) {
      now.player.needs[need as keyof typeof now.player.needs] = 90;
    }
    now.player.items.push('bat');
    window.__session.engine.advance(0);
  });
  const near = await page.waitForFunction(() => {
    const me = window.__city.self();
    const [one] = window.__city
      .traffic()
      .people.filter((p) => me && Math.hypot(p.x - me.x, p.y - me.y) < 200);
    return one?.who ?? null;
  });
  return (await near.jsonValue())!;
}

test('whoever was robbed comes after the player, who can hit back or run', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  const who = await outside(page);
  await page.evaluate((one) => window.__city.provoke(one), who);
  const bar = page.locator('.fight-bar');
  await expect(bar).toContainText('is after you!');
  // What is in the player's pockets, a press away.
  await bar.getByRole('button', { name: 'Bat' }).click();
  await expect(bar.getByRole('button', { name: 'Bat' })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('fight.png') });
  // They reach a player who stands still, and it hurts.
  await expect
    .poll(() => page.evaluate(() => window.__session.state.player.needs.health), {
      timeout: 20_000,
    })
    .toBeLessThan(90);
  expect(errors).toEqual([]);
});

test('somebody lives behind the door of an ordinary house', async ({ page, isMobile }) => {
  test.skip(isMobile, 'The arrow keys are on a keyboard.');
  const errors = watchErrors(page);
  await startRun(page);
  await outside(page);
  const start = await page.evaluate(() => window.__city.position());
  const house = BLOCKS.flatMap((block) => block.buildings)
    .filter((b) => b.shape === 'house' && b.lot === null)
    .sort(
      (a, b) =>
        Math.hypot(a.door.x - start.x, a.door.y - start.y) -
        Math.hypot(b.door.x - start.x, b.door.y - start.y),
    )[0]!;
  await page.evaluate((door) => window.__city.standAt(door), house.door);
  await page.waitForTimeout(600);
  await page.screenshot({ path: test.info().outputPath('houses.png') });
  await page.keyboard.press('Shift');
  await page.keyboard.down('ArrowUp');
  await expect.poll(() => page.evaluate(() => window.__city.room()?.place)).toBe('home');
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: test.info().outputPath('visit.png') });
  // It is still somebody else's home: nothing in it is the player's to use.
  expect(await page.evaluate(() => window.__session.state.player.housing.id)).toBe('street');
  await page.keyboard.down('ArrowDown');
  await expect.poll(() => page.evaluate(() => window.__city.room())).toBeNull();
  await page.keyboard.up('ArrowDown');
  expect(errors).toEqual([]);
});

test('applying for a job is done at the counter, not from the doorway', async ({ page }) => {
  await startRun(page);
  await outside(page);
  await page.evaluate(() => {
    (window.__session.state as GameState).player.items.push('id_card', 'work_clothes', 'phone');
    window.__city.walkTo('diner');
  });
  await page.waitForFunction(() => window.__city.room()?.place === 'diner');
  const door = await page.evaluate(() => window.__city.room()!);
  await page.getByRole('button', { name: /Apply: Dishwasher/ }).click();
  const interview = page.getByRole('dialog', { name: 'Interview: Dishwasher' });
  await expect(interview).toBeVisible();
  const there = await page.evaluate(() => window.__city.room()!);
  expect(Math.abs(there.x - door.x) + Math.abs(there.y - door.y)).toBeGreaterThan(2);
});

/** The longest step between two frames, in map pixels, while `run` is going on. */
async function longestStep(page: Page, run: () => Promise<void>): Promise<number> {
  await page.evaluate(() => {
    const seen = { most: 0, on: true };
    (window as unknown as { steps: typeof seen }).steps = seen;
    let last = window.__city.self();
    const look = (): void => {
      const now = window.__city.self();
      if (now && last) seen.most = Math.max(seen.most, Math.hypot(now.x - last.x, now.y - last.y));
      last = now ?? last;
      if (seen.on) requestAnimationFrame(look);
    };
    look();
  });
  await run();
  return page.evaluate(() => {
    const { steps } = window as unknown as { steps: { most: number; on: boolean } };
    steps.on = false;
    return steps.most;
  });
}

test('walking into the park does not move the player anywhere else', async ({ page, isMobile }) => {
  test.skip(isMobile, 'The arrow keys are on a keyboard.');
  await startRun(page);
  await outside(page);
  const park = BLOCKS.flatMap((block) => block.buildings).find((b) => b.id === 'park')!;
  // On the pavement at a corner, far from the path in the middle.
  await page.evaluate((cell) => window.__city.standAt(cell), {
    x: park.x + 1,
    y: park.y + park.h,
  });
  await page.waitForTimeout(300);
  const most = await longestStep(page, async () => {
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(400);
    await page.keyboard.up('ArrowUp');
  });
  expect((await state(page)).player).toMatchObject({ place: 'park', outside: false });
  const { x, y } = await page.evaluate(() => window.__city.position());
  expect(x).toBe(park.x + 1);
  expect(y).toBeLessThan(park.y + park.h);
  // At walking pace, even on a slow computer.
  expect(most).toBeLessThan(10);
});

test('buying something leaves the player where they stand', async ({ page }) => {
  await startRun(page);
  await outside(page);
  await page.evaluate(() => {
    (window.__session.state as GameState).finance.cash = 50_000;
    window.__city.walkTo('mall');
  });
  await page.waitForFunction(() => window.__city.room()?.place === 'mall', null, {
    timeout: 25_000,
  });
  const door = (await page.evaluate(() => window.__city.room()))!;
  for (let id = 0; id < 12; id++) {
    // Up to the first shelf that can be reached and is away from the door.
    await page.evaluate((thing) => window.__city.useThing(thing), id);
    await page.waitForTimeout(400);
    const at = (await page.evaluate(() => window.__city.room()))!;
    if (Math.abs(at.x - door.x) + Math.abs(at.y - door.y) > 1) break;
  }
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => window.__city.room()!);
  expect(Math.abs(before.x - door.x) + Math.abs(before.y - door.y)).toBeGreaterThan(1);
  await page.evaluate(() => window.__session.dispatch({ type: 'buy', good: 'paints' }));
  expect((await state(page)).player.things).toEqual({ paints: 1 });
  const after = await page.evaluate(() => window.__city.room()!);
  expect([after.x, after.y]).toEqual([before.x, before.y]);
});
