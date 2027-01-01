import { expect, type Locator, type Page } from '@playwright/test';
import type { City } from '../../src/game/scene.ts';
import type { GameState } from '../../src/sim/core/types.ts';
import type { Session } from '../../src/ui/session.ts';

declare global {
  interface Window {
    __session: Session;
    __city: City;
  }
}

/** How a person operates the page. Each test sticks to one. */
export type Hand = 'mouse' | 'keys' | 'taps';

/** Collects console errors and page errors, to be asserted empty at the end. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Tabs forward until the element has focus, as a keyboard player would. */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let i = 0; i < 120; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Could not reach ${target} with the Tab key`);
}

export async function use(page: Page, hand: Hand, target: Locator): Promise<void> {
  if (hand === 'mouse') await target.click();
  else if (hand === 'taps') await target.tap();
  else {
    await tabTo(page, target);
    await page.keyboard.press('Enter');
  }
}

export const action = (page: Page, name: string | RegExp): Locator =>
  page.locator('.panel button.action').filter({ hasText: name });

export const state = (page: Page): Promise<GameState> =>
  page.evaluate(() => structuredClone(window.__session.state) as GameState);

/** Waits until nothing is under way. */
export const idle = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => !window.__session.state.player.activity);
};

/** Says no to the tutorial. A new life offers it to whoever has not seen it. */
export async function playedBefore(page: Page, hand: Hand = 'mouse'): Promise<void> {
  await use(page, hand, page.getByRole('button', { name: "I've played before" }));
}

/** From the start screen into a new life, past the sign of day one. */
export async function begin(
  page: Page,
  hand: Hand = 'mouse',
  name: string | RegExp = 'Start with $0',
): Promise<void> {
  await use(page, hand, page.getByRole('button', { name }));
  await use(page, hand, page.getByRole('button', { name: 'Get up' }));
}
/** What can be left alone on the start screen is behind one button. */
export const startOptions = (page: Page): Promise<void> =>
  page.getByRole('button', { name: 'Options' }).click();

export async function startRun(
  page: Page,
  hand: Hand = 'mouse',
  link = 'city=phoenix&seed=e2e',
): Promise<void> {
  await page.goto(`/?test#${link}`);
  await begin(page, hand);
  await playedBefore(page, hand);
  await expect(page.locator('.panel-title')).toHaveText('Park');
}

/** The list of actions starts folded away when things may move. */
export async function showList(page: Page): Promise<void> {
  const list = page.locator('.panel-title');
  if (!(await list.isVisible())) await page.getByRole('button', { name: /^List/ }).click();
  await expect(list).toBeVisible();
}

/** Answers an event if one has arrived, taking the first choice that is open. */
export async function answerEvent(page: Page, hand: Hand = 'mouse'): Promise<boolean> {
  const pay = page.locator('.banners.holding');
  if (await pay.isVisible()) {
    if (hand === 'keys') await page.keyboard.press('Shift');
    else await use(page, hand, pay);
  }
  const getUp = page.locator('dialog.day-over').getByRole('button', { name: 'Get up' });
  if (await getUp.isVisible()) await use(page, hand, getUp);
  const event = page.locator('dialog.triplicate');
  if (!(await event.isVisible())) return false;
  const carryOn = event.getByRole('button', { name: 'Carry on' });
  // A fight or a chase asks again after every round.
  for (let round = 0; round < 20 && (await event.isVisible()); round++) {
    if (await carryOn.isVisible()) await use(page, hand, carryOn);
    else await use(page, hand, event.locator('button.action:not([aria-disabled])').first());
  }
  await expect(event).toBeHidden();
  return true;
}

export async function goTo(page: Page, hand: Hand, place: string, id: string): Promise<void> {
  await answerEvent(page, hand);
  const box = page.getByRole('combobox', { name: 'Where to?' });
  if (hand === 'keys') await page.keyboard.press('/');
  else await use(page, hand, box);
  await expect(box).toBeFocused();
  await box.pressSequentially(place);
  const answer = page.locator(`#where-to-list [data-key="go-${id}"]`);
  await expect(answer).toBeVisible();
  if (hand === 'keys') await page.keyboard.press('Enter');
  else await use(page, hand, answer);
  await page.waitForFunction((want) => window.__session.state.player.place === want, id);
  await expect(page.locator('.panel-title')).not.toHaveText('On the street');
}

/** Unfolds the part of the panel that holds an action, as a player looking for it would. */
export async function unfold(page: Page, hand: Hand, name: string | RegExp): Promise<void> {
  const target = action(page, name).first();
  await expect(target).toBeAttached();
  if (await target.isVisible()) return;
  const fold = page
    .locator('.panel details')
    .filter({ has: page.locator('button.action').filter({ hasText: name }) });
  await use(page, hand, fold.locator('summary'));
}

export async function perform(page: Page, hand: Hand, name: string | RegExp): Promise<void> {
  await answerEvent(page, hand);
  await unfold(page, hand, name);
  await use(page, hand, action(page, name));
  await idle(page);
}

export const noSideScroll = async (page: Page, where: string): Promise<void> => {
  const wide = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('.sheet-body, .panel-body')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => `${el.tagName}.${el.className} ${el.scrollWidth}>${el.clientWidth}`),
  );
  expect(wide, `sideways scrolling: ${where}`).toEqual([]);
};

/**
 * Headless Chromium draws WebGL on the processor, which starves parallel tests. Without it the map
 * uses its plain canvas renderer, and with reduced motion the crowd stands still; the interface
 * under test is the same.
 */
export const LIGHT = {
  launchOptions: { args: ['--disable-webgl'] },
  contextOptions: { reducedMotion: 'reduce' as const },
};

/** Opens one of the windows behind the face button. */
export async function openWindow(page: Page, name: string, hand: Hand = 'mouse'): Promise<void> {
  const nav = page.getByRole('navigation');
  await use(page, hand, nav.getByRole('button', { name: 'Options' }));
  await use(page, hand, nav.getByRole('button', { name, exact: true }));
}
