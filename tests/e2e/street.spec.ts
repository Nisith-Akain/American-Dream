/** The street: other people, other people's cars, and the police. */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '../../src/sim/core/types.ts';
import { LIGHT, showList, startRun, state, watchErrors, openWindow } from './helpers.ts';

// Cars and people move here, so only the drawing is made lighter. shop.spec.ts still draws with WebGL.
test.use({ launchOptions: LIGHT.launchOptions });

/** Around noon, in good health, with the police a few steps away. */
async function police(page: Page): Promise<void> {
  await page.evaluate(() => {
    const now = window.__session.state as GameState;
    now.hour = 36;
    for (const need of Object.keys(now.player.needs)) {
      now.player.needs[need as keyof typeof now.player.needs] = 90;
    }
    now.scene = {
      ...{ kind: 'chase', crime: 'theft', selfDefense: false, gap: 1, hid: false, ran: false },
      text: 'An officer has seen you.',
    };
    now.events.pending = { eventId: 'scene', hour: now.hour, npc: null };
    // No such choice: this only tells the page that something changed.
    window.__session.dispatch({ type: 'choose', choice: 99 });
  });
}

test('someone who stands still is caught, and spends the night in a cell', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await police(page);
  await expect(page.locator('.alarm-count')).toContainText('POLICE!');
  await expect(page.locator('.alarm')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('dialog.triplicate')).toContainText('In jail', { timeout: 30_000 });
  await expect(page.locator('.chase')).toBeHidden();
  expect((await state(page)).player.law.charge).toMatchObject({ crime: 'theft', ran: false });
  await page.locator('dialog.triplicate button.action').first().click();
  await page.getByRole('button', { name: 'Carry on' }).click();
  await page.waitForFunction(() => window.__session.state.player.law.term === null);
  expect(errors).toEqual([]);
});

test('moving when the police arrive starts a chase', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await police(page);
  await expect(page.locator('.alarm')).toBeVisible();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.alarm')).toBeHidden();
  await expect(page.locator('.chase')).toBeVisible();
  await expect(page.locator('dialog.triplicate')).toContainText('In jail', { timeout: 30_000 });
  expect((await state(page)).player.law.charge).toMatchObject({ crime: 'theft', ran: true });
  expect(errors).toEqual([]);
});

test.describe('with less movement', () => {
  test.use({ contextOptions: LIGHT.contextOptions });
  test('a chase is settled by choices alone', async ({ page }) => {
    const errors = watchErrors(page);
    await startRun(page);
    await police(page);
    const event = page.locator('dialog.triplicate');
    for (let i = 0; i < 40 && (await state(page)).scene?.kind === 'chase'; i++) {
      await expect(page.locator('.chase')).toBeHidden();
      await event.locator('button.action').first().click();
    }
    expect((await state(page)).scene?.kind).not.toBe('chase');
    expect(errors).toEqual([]);
  });
});

test('a car can be bought and driven', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const errors = watchErrors(page);
  await startRun(page);
  await showList(page);
  await page.evaluate(() => {
    const now = window.__session.state as GameState;
    now.hour = 36;
    now.player.items.push('id_card');
    now.finance.cash = 900_000;
    window.__session.dispatch({ type: 'travel', place: 'car_lot' });
  });
  await page.getByRole('button', { name: 'Look at the cars' }).click();
  await page
    .locator('.car-card')
    .filter({ hasText: 'Tired sedan' })
    .getByRole('button', { name: /^Buy for \$3,200/ })
    .click();
  await expect(page.getByRole('dialog', { name: 'Your own car' })).toContainText('sedan is yours');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__session.state.player.activity === null);
  expect((await state(page)).player.car).toMatchObject({ id: 'sedan', stolen: false });
  await page.keyboard.press('y');
  await expect(page.locator('dialog')).toContainText('Tired sedan');
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  await page.keyboard.type('cops');
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel-title')).toHaveText('Police station', { timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('someone in the street can be talked to, and is known afterwards', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const errors = watchErrors(page);
  await startRun(page);
  await page.evaluate(() => {
    (window.__session.state as GameState).hour = 36;
    window.__session.dispatch({ type: 'step_out' });
  });
  const dialog = page.locator('dialog[open]');
  const canvas = (await page.locator('.stage canvas').boundingBox())!;
  for (let i = 0; i < 200 && !(await dialog.isVisible()); i++) {
    const { people, player } = await page.evaluate(() => window.__city.traffic());
    const near = people.find((p) => Math.hypot(p.x - player.x, p.y - player.y) < 85);
    if (near) await page.mouse.click(canvas.x + near.screenX, canvas.y + near.screenY - 4);
    await page.waitForTimeout(120);
  }
  await dialog.getByRole('button', { name: /^1? ?Talk/ }).click();
  await page.waitForFunction(() => Object.keys(window.__session.state.known).length === 1);
  await page.waitForFunction(() => window.__session.state.player.activity === null);
  await openWindow(page, 'People');
  await expect(dialog).toContainText('From the street');
  expect(errors).toEqual([]);
});

test('E talks to whoever is close, and looks at a car', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await startRun(page);
  await page.evaluate(() => {
    (window.__session.state as GameState).hour = 36;
    window.__session.dispatch({ type: 'travel', place: 'diner' });
  });
  // Out of the door and onto the pavement, away from the regulars in the park.
  await page.keyboard.down('s');
  await expect(page.locator('.panel-title')).toHaveText('On the street');
  await page.keyboard.up('s');
  const dialog = page.locator('dialog[open]');
  const near = () => page.evaluate(() => window.__city.traffic().near);
  /** Stands still and presses E when the sign over somebody or something says so. */
  const pressFor = async (wanted: (sign: string) => boolean, shows: RegExp): Promise<void> => {
    await expect(async () => {
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect.poll(async () => wanted((await near()) ?? ''), { timeout: 20_000 }).toBe(true);
      await page.keyboard.press('e');
      await expect(dialog).toContainText(shows, { timeout: 500 });
    }).toPass({ timeout: 50_000 });
  };
  await pressFor((sign) => sign === 'Talk', /Somebody from/);
  // They wait while the player decides, and no sign hangs over the street meanwhile.
  const before = await page.evaluate(() => window.__city.traffic());
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => window.__city.traffic());
  expect(after.near).toBeNull();
  const still = after.people.filter((p) =>
    before.people.some((q) => q.who === p.who && q.x === p.x && q.y === p.y),
  );
  expect(still.length).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  // Down to the edge of the road, where the cars are.
  await page.keyboard.down('s');
  await page.waitForTimeout(300);
  await page.keyboard.up('s');
  await pressFor((sign) => sign !== '' && !sign.startsWith('Talk'), /It is not yours/);
  expect(errors).toEqual([]);
});

test('E talks to people indoors and opens the showroom', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await startRun(page);
  await page.evaluate(() => {
    (window.__session.state as GameState).hour = 36;
    window.__session.dispatch({ type: 'travel', place: 'car_lot' });
  });
  const near = () => page.evaluate(() => window.__city.traffic().near);
  await expect(page.locator('.panel-title')).toHaveText('Car lot');
  // Up from the door to the cars in the middle of the room.
  await page.keyboard.down('w');
  await expect.poll(near).toBe('Look at the cars');
  await page.keyboard.up('w');
  await page.keyboard.press('e');
  await expect(page.getByRole('dialog', { name: 'Cars for sale' })).toBeVisible();
});

test('pressing anywhere else closes the search list', async ({ page }, info) => {
  await startRun(page);
  const box = page.getByRole('combobox', { name: 'Where to?' });
  const list = page.locator('#where-to-list');
  const canvas = (await page.locator('.stage canvas').boundingBox())!;
  const at = [canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.8] as const;
  for (const typed of ['', 'mall']) {
    await box.click();
    await box.fill(typed);
    await expect(list).toBeVisible();
    if (info.project.use.hasTouch) await page.touchscreen.tap(...at);
    else await page.mouse.click(...at);
    await expect(list).toBeHidden();
    await expect(box).not.toBeFocused();
  }
});

test('the street can be brought closer, and stays that way', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await showList(page);
  const spread = () =>
    page.evaluate(() => {
      const [a, b] = window.__city.traffic().cars;
      return Math.abs(a!.screenX - b!.screenX) / Math.abs(a!.x - b!.x);
    });
  await expect.poll(spread).toBeGreaterThan(0);
  const before = await spread();
  await page.getByRole('button', { name: 'Closer' }).click();
  await expect.poll(spread).toBeCloseTo(before + 1, 1);
  await page.getByRole('button', { name: 'Farther away' }).click();
  await page.getByRole('button', { name: 'Farther away' }).click();
  await expect.poll(spread).toBeCloseTo(before - 1, 1);
  await page.reload();
  await page.getByRole('button', { name: /continue/i }).click();
  await expect.poll(spread).toBeCloseTo(before - 1, 1);
  expect(errors).toEqual([]);
});

test('homes and cars for sale stay behind when you leave', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await startRun(page);
  await showList(page);
  for (const [place, offer] of [
    ['realty', '.panel [data-key^="home-"]'],
    ['car_lot', '.panel [data-key="cars"]'],
  ] as const) {
    await page.evaluate((to) => {
      (window.__session.state as GameState).hour = 34;
      window.__session.dispatch({ type: 'travel', place: to });
    }, place);
    await expect(page.locator(offer).first()).toBeVisible();
    // Down over the mat and out of the door, as a player would.
    await page.locator('.panel-title').click();
    await page.keyboard.down('s');
    await expect(page.locator('.panel-title')).toHaveText('On the street');
    await page.keyboard.up('s');
    await expect(page.locator(offer)).toHaveCount(0);
  }
});
