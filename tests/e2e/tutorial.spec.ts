/** The first minute: the menus one by one. */
import { expect, test, type Page } from '@playwright/test';
import { LIGHT, begin, noSideScroll, openWindow, playedBefore, watchErrors } from './helpers.ts';

test.use({ launchOptions: LIGHT.launchOptions });

const card = (page: Page) => page.locator('.tutorial');
const start = async (page: Page): Promise<void> => {
  await page.goto('/?test#city=phoenix&seed=lesson');
  await begin(page);
};

test('the tutorial teaches each menu by using it', async ({ page, isMobile }, info) => {
  const errors = watchErrors(page);
  await start(page);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await expect(card(page)).toContainText('New here?');
  await shot('0-question');
  // The tip that says the same stays away.
  await expect(page.locator('.toast')).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Show me how' }).click();
  /** Presses the key, or on a phone taps what the card points at. */
  const press = async (key: string, tap: string): Promise<void> => {
    if (isMobile) await page.locator(tap).tap();
    else await page.keyboard.press(key);
  };
  const step = async (n: number, text: string | RegExp): Promise<void> => {
    await expect(card(page)).toContainText(`${n} of 11`);
    await expect(card(page)).toContainText(text);
    await expect(card(page)).toBeInViewport({ ratio: 1 });
    await noSideScroll(page, `tutorial ${n}`);
    await shot(`${n}`);
  };
  const close = () => press('Escape', 'dialog[open] .close');

  await expect(page.locator('.tutorial button:focus')).toHaveCount(0);
  await step(1, isMobile ? 'Tap the ground' : 'arrow keys');
  // The wrong key does what it always does, and the lesson waits.
  if (!isMobile) {
    await page.keyboard.press('c');
    await expect(page.getByRole('dialog', { name: 'City map' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card(page)).toContainText('1 of 11');
    await page.keyboard.down('ArrowDown');
    await expect(card(page)).toContainText('2 of 11');
    await page.keyboard.up('ArrowDown');
  } else {
    await page.touchscreen.tap(195, 600);
    await expect(card(page)).toContainText('2 of 11');
  }
  await step(2, /list/i);
  await press('b', '.stage-tools [aria-keyshortcuts="B"]');
  await step(3, 'again');
  await press('b', '.stage-tools [aria-keyshortcuts="B"]');
  await step(4, /map/i);
  await press('c', '.stage-tools [aria-keyshortcuts="C"]');
  await step(5, 'close the map');
  await close();
  await step(6, 'your face');
  await page.locator('.face').click();
  await step(7, 'Banking app');
  await press('k', '.face-list button:first-child');
  await step(8, 'invest');
  await close();
  await step(9, /work/i);
  await press('j', '.work');
  await step(10, 'jobs in town');
  await close();
  await step(11, 'type shelter');
  const box = page.getByRole('combobox', { name: 'Where to?' });
  if (isMobile) await box.tap();
  else await page.keyboard.press('/');
  await box.pressSequentially('shelter');
  if (isMobile) await page.locator('#where-to-list [data-key="go-shelter"]').tap();
  else await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('all you need');
  await shot('12-end');
  await page.waitForFunction(() => window.__session.state.player.place === 'shelter');
  await card(page).getByRole('button', { name: 'Start playing' }).click();
  await expect(card(page)).toBeHidden();
  await expect(page.locator('.pointed-at')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('whoever has played before is asked only once, and can look again', async ({ page }) => {
  await start(page);
  await playedBefore(page);
  await expect(card(page)).toBeHidden();
  await openWindow(page, 'More');
  await page.getByRole('button', { name: /^Tutorial/ }).click();
  await card(page).getByRole('button', { name: 'Show me how' }).click();
  // Skipping the map also skips closing it.
  for (const n of [1, 2, 3, 4]) {
    await expect(card(page)).toContainText(`${n} of 11`);
    await card(page).getByRole('button', { name: 'Skip this one' }).click();
  }
  await expect(card(page)).toContainText('6 of 11');
  await playedBefore(page);
  await openWindow(page, 'More');
  await page.getByRole('button', { name: /^Save and leave/ }).click();
  await page.goto('/?test#city=phoenix&seed=another');
  await page.reload();
  await page.getByRole('button', { name: 'Start with $0' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Replace|^Start/ })
    .click();
  await page.getByRole('button', { name: 'Get up' }).click();
  await page.waitForFunction(() => window.__city?.self() != null);
  await expect(card(page)).toBeHidden();
});
