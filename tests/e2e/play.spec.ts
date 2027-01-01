/** Day one, three times over: mouse only, keyboard only, and taps only on a phone. */
import { expect, test, type Page } from '@playwright/test';
import {
  answerEvent,
  goTo,
  LIGHT,
  noSideScroll,
  perform,
  startRun,
  state,
  use,
  watchErrors,
  type Hand,
  openWindow,
} from './helpers.ts';

test.use(LIGHT);

/** Eat, earn, find a bed and wake up on day two. */
async function firstDay(page: Page, hand: Hand, look: () => Promise<void>): Promise<void> {
  await startRun(page, hand);
  await use(page, hand, page.getByRole('button', { name: 'Speed 4' }));
  await look();

  await goTo(page, hand, 'Shelter', 'shelter');
  const hungry = (await state(page)).player.needs.food;
  await perform(page, hand, 'free meal');
  expect((await state(page)).player.needs.food).toBeGreaterThan(hungry);
  await look();

  await goTo(page, hand, 'Park', 'park');
  await perform(page, hand, 'Collect cans');
  expect((await state(page)).finance.cash).toBeGreaterThan(0);

  await goTo(page, hand, 'Shelter', 'shelter');
  // Skip the afternoon: nothing is being tested by waiting for check-in to open.
  await page.evaluate(() => window.__session.engine.advance(17 - window.__session.state.hour));
  await perform(page, hand, 'Check in for a bed');
  expect((await state(page)).player.hasShelterBed).toBe(true);
  await look();
  await perform(page, hand, 'in your shelter bed');
  for (let i = 0; i < 8 && (await state(page)).hour < 24; i++) {
    await perform(page, hand, 'Wait an hour');
  }
  await answerEvent(page, hand);
  expect((await state(page)).hour).toBeGreaterThanOrEqual(24);
  await expect(page.locator('.hud-date')).toContainText('2');
  await look();
}

test('a day with only the mouse', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const errors = watchErrors(page);
  await firstDay(page, 'mouse', async () => undefined);
  expect(errors).toEqual([]);
});

test('a day with only the keyboard', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const errors = watchErrors(page);
  await firstDay(page, 'keys', async () => undefined);
  expect(errors).toEqual([]);
});

test('a day with only taps on a phone, never scrolling sideways', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  const errors = watchErrors(page);
  await firstDay(page, 'taps', () => noSideScroll(page, 'game'));
  for (const name of ['Money', 'People', 'You', 'News', 'More']) {
    await openWindow(page, name, 'taps');
    await noSideScroll(page, name);
    await page.getByRole('button', { name: `Close ${name}` }).tap();
  }
  expect(errors).toEqual([]);
});

test('the keys for speed, pause, windows and places work', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await startRun(page, 'keys');
  const pressed = page.locator('.speeds [aria-pressed="true"]');
  await page.keyboard.press('+');
  await expect(pressed).toHaveText('2x');
  await page.keyboard.press('p');
  await expect(pressed).toHaveText('Pause');
  await page.keyboard.press('p');
  await expect(pressed).toHaveText('2x');
  await page.keyboard.press('-');
  await expect(pressed).toHaveText('1x');
  for (const [key, title] of [
    ['m', 'Money'],
    ['f', 'People'],
    ['y', 'You'],
    ['n', 'News'],
  ] as const) {
    await page.keyboard.press(key);
    await expect(page.getByRole('dialog', { name: title })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.keyboard.press('g');
  await expect(page.getByRole('combobox', { name: 'Where to?' })).toBeFocused();
});

/** With motion reduced nobody else moves, so any change to the map is the player. */
async function walks(page: Page, key: string): Promise<boolean> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startRun(page, 'keys');
  const map = page.locator('.stage canvas');
  await page.waitForTimeout(500); // the camera settles
  const before = await map.screenshot();
  await page.keyboard.down(key);
  await page.waitForTimeout(1200); // a key has to be held for a while
  await page.keyboard.up(key);
  await page.waitForTimeout(500);
  return !before.equals(await map.screenshot());
}

test('W walks', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  expect(await walks(page, 'w')).toBe(true);
});

test('the up arrow walks', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  expect(await walks(page, 'ArrowUp')).toBe(true);
});

test('walking out of the park with the keyboard leaves the park', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await walks(page, 'w');
  await expect(page.locator('.panel-title')).toHaveText('On the street', { timeout: 1000 });
});

test('a keyboard player keeps their place after an action', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await startRun(page, 'keys');
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await use(page, 'keys', page.locator('.panel button.action').filter({ hasText: 'Wait an hour' }));
  await page.waitForFunction(() => !window.__session.state.player.activity);
  await expect(page.locator('.panel button.action').first()).toBeVisible();
  // Focus should still be somewhere in the panel, not thrown back to the top of the page.
  expect(await page.evaluate(() => document.activeElement?.closest('.panel') !== null)).toBe(true);
});

test('small hints say how to stop walking and where the rest is', async ({
  page,
  isMobile,
}, info) => {
  await startRun(page);
  const stop = page.getByText('X to stop', { exact: true });
  const more = page.getByText('B for more', { exact: true });
  await expect(stop).toBeHidden();
  await page.evaluate(() => window.__city.walkTo('mall'));
  if (isMobile) {
    // There is no X or B on a phone.
    await expect(page.getByRole('button', { name: 'Skip walk' })).toBeVisible();
    await expect(stop).toBeHidden();
    await expect(more).toHaveCount(0);
    return;
  }
  await expect(stop).toBeVisible();
  await page.screenshot({ path: info.outputPath('walking.png') });
  await page.keyboard.press('x');
  await expect(stop).toBeHidden();
  const at = await page.evaluate(() => window.__city.position());
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__city.position())).toEqual(at);
  expect(await page.evaluate(() => window.__city.isWalking())).toBe(false);
  // The hint belongs to the options in the corner, and goes when the list is open.
  await page.evaluate(() => window.__session.dispatch({ type: 'travel', place: 'park' }));
  if (await page.locator('.panel-title').isVisible()) await page.keyboard.press('b');
  await expect(more).toBeVisible();
  await page.screenshot({ path: info.outputPath('more.png') });
  await page.keyboard.press('b');
  await expect(more).toHaveCount(0);
});
