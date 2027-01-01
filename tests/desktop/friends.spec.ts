import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { answerEvent } from '../e2e/helpers.ts';

/** Set to a built .exe to test that instead of the source. */
const EXE = process.env['GAME_EXE'];
/** Tests that run at the same time must not find each other. */
const worker = Number(process.env['TEST_PARALLEL_INDEX'] ?? 0) * 20;
const PORT = String(48_100 + worker);
const FIND = String(48_110 + worker);

const folders: string[] = [];
const apps: ElectronApplication[] = [];
const errors: string[] = [];
async function launch(folder?: string): Promise<{ page: Page; folder: string }> {
  const home = folder ?? mkdtempSync(join(tmpdir(), 'american-dream-'));
  if (!folder) folders.push(home);
  const app = await _electron.launch({
    ...(EXE ? { executablePath: EXE, args: ['--test'] } : { args: ['.', '--test'] }),
    env: {
      ...(process.env as Record<string, string>),
      ...{ AMERICAN_DREAM_DATA: home },
      ...{ AMERICAN_DREAM_PORT: PORT, AMERICAN_DREAM_SEARCH_PORT: FIND },
    },
  });
  apps.push(app);
  const page = await app.firstWindow();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await expect(page.getByRole('button', { name: 'Start with $0' })).toBeVisible();
  return { page, folder: home };
}
test.beforeEach(() => void errors.splice(0));
test.afterEach(async () => {
  for (const app of apps.splice(0)) await app.close().catch(() => undefined);
});
test.afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

async function friends(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Play with friends' }).click();
  await page.getByLabel('Your name').fill(name);
}
async function inGame(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__city?.self() != null);
  // Only a new life on a computer that has not seen the tutorial is offered it.
  const played = page.getByRole('button', { name: "I've played before" });
  if (await played.isVisible()) await played.click();
}
/** Ana opens a world, Ben finds it and knocks. */
async function knock(ana: Page, ben: Page): Promise<void> {
  await friends(ana, 'Ana');
  await ana.getByRole('button', { name: /^Open a new world/ }).click();
  await inGame(ana);
  await friends(ben, 'Ben');
  await ben.getByRole('button', { name: /^Join Ana's world/ }).click();
  await expect(ben.getByText(/They have to let you in/)).toBeVisible();
}
const letIn = (ana: Page): Promise<void> => ana.getByRole('button', { name: 'Let Ben in' }).click();
const say = async (page: Page, text: string): Promise<void> => {
  const box = page.getByRole('textbox', { name: 'Say something' });
  if (!(await box.isVisible())) await page.keyboard.press('t');
  await box.fill(text);
  await box.press('Enter');
};
const position = (page: Page) => page.evaluate(() => window.__city.self()!);

test('two games share a world: the knock, the street and the chat', async () => {
  const info = test.info();
  const [{ page: ana }, { page: ben, folder }] = [await launch(), await launch()];
  await knock(ana, ben);
  await expect(ana.getByText('Ben wants to join your world.')).toBeVisible();
  await ana.screenshot({ path: info.outputPath('knock.png') });
  expect(await ben.evaluate(() => window.__city)).toBeUndefined();
  await letIn(ana);
  await inGame(ben);

  // The same city, the same luck, and each other.
  const [a, b] = await Promise.all(
    [ana, ben].map((page) => page.evaluate(() => window.__session.state)),
  );
  expect(b!.seed).toBe(a!.seed);
  expect(b!.player.name).toBe('Ben');
  await expect.poll(() => ana.evaluate(() => window.__city.seen().length)).toBe(1);
  await expect.poll(() => ben.evaluate(() => window.__city.seen().length)).toBe(1);

  // Ben walks, and Ana sees him walk.
  await ben.keyboard.down('ArrowDown');
  await ben.waitForTimeout(500);
  await ben.keyboard.up('ArrowDown');
  await ben.keyboard.down('ArrowRight');
  await ben.waitForTimeout(700);
  await ben.keyboard.up('ArrowRight');
  const there = await position(ben);
  await expect
    .poll(async () => {
      const [seen] = await ana.evaluate(() => window.__city.seen());
      return seen ? Math.round(Math.hypot(seen.x - there.x, seen.y - there.y)) : 999;
    })
    .toBeLessThan(3);

  await say(ben, 'hello from Ben');
  await expect(ana.locator('.toast').filter({ hasText: 'Ben: hello from Ben' })).toBeVisible();
  await say(ana, 'hi <b>Ben</b>');
  await expect(ben.locator('.chat-lines')).toContainText('Ana: hi <b>Ben</b>');
  await expect(ana.locator('.chat-lines')).toContainText('Ben: hello from Ben');
  // Letters typed in the chat are not steps and open no windows.
  await say(ben, 'money map wasd');
  expect(await position(ben)).toMatchObject({ x: there.x, y: there.y });
  await expect(ben.locator('dialog[open]')).toHaveCount(0);
  await ana.screenshot({ path: info.outputPath('ana.png') });
  await ben.screenshot({ path: info.outputPath('ben.png') });

  // Ben's game is closed and opened again: no second knock, and the same life.
  // Nothing is saved by hand here: closing the window has to do it.
  await ben.evaluate(() => window.__session.dispatch({ type: 'wait', hours: 3 }));
  await ben.waitForFunction(() => window.__session.state.hour === 9);
  await apps[1]!.close();
  await expect(ana.locator('.chat-people')).toContainText('Nobody has joined yet');
  const { page: again } = await launch(folder);
  await friends(again, 'Ben');
  await again.getByRole('button', { name: /^Join Ana's world/ }).click();
  await inGame(again);
  expect(await again.evaluate(() => window.__session.state.hour)).toBe(9);

  // The host leaves, and Ben is told.
  await apps[0]!.close();
  await expect(again.getByText(/The world was closed|connection was lost/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('no means no, and the life played alone is left alone', async () => {
  const [{ page: ana }, { page: ben }] = [await launch(), await launch()];
  await ben.getByRole('button', { name: 'Start with $0' }).click();
  await expect(ben.getByRole('button', { name: 'Get up' })).toBeFocused();
  await ben.keyboard.press('Enter');
  await inGame(ben);
  await ben.evaluate(() => window.__session.save());
  await ben.reload();
  const resume = ben.getByRole('button', { name: /^Continue day 1/ });
  await expect(resume).toBeVisible();
  await knock(ana, ben);
  await ana.getByRole('button', { name: 'No', exact: true }).click();
  await expect(ben.getByText('They said no this time.')).toBeVisible();
  await expect(ben.getByRole('button', { name: /^Join Ana's world/ })).toBeVisible();
  await ben.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  expect(errors).toEqual([]);
});

test('nobody gets more than a day ahead, until the host says so', async () => {
  const info = test.info();
  const [{ page: ana }, { page: ben }] = [await launch(), await launch()];
  await knock(ana, ben);
  await letIn(ana);
  await inGame(ben);
  /** Lets time pass without anything happening to the player. */
  const wait = (page: Page): Promise<void> =>
    page.evaluate(() => {
      window.__session.state.player.needs.food = 90;
      window.__session.state.player.needs.sleep = 90;
      window.__session.dispatch({ type: 'wait', hours: 24 });
    });
  const hour = (page: Page): Promise<number> => page.evaluate(() => window.__session.state.hour);
  const skipEvents = (page: Page) =>
    page.evaluate(() => {
      window.__session.state.events.lastRandomHour = 1e9;
    });
  await Promise.all([skipEvents(ana), skipEvents(ben)]);
  // Day one to day two is free. The next midnight has to wait for Ben.
  await expect
    .poll(
      async () => {
        // Some lives are offered a couch on the second day, and the clock waits for an answer.
        await answerEvent(ana);
        await wait(ana);
        return hour(ana);
      },
      { timeout: 40_000 },
    )
    .toBe(47);
  await expect(ana.locator('.waiting-for')).toContainText('Waiting for Ben to finish the day');
  await ana.screenshot({ path: info.outputPath('waiting.png') });
  await ana.getByRole('button', { name: 'Stop waiting for each other' }).click();
  await expect.poll(() => hour(ana)).toBeGreaterThan(47);
  expect(errors).toEqual([]);
});

test('a huge world, kept as a file and opened again', async () => {
  const info = test.info();
  const { page } = await launch();
  await friends(page, 'Ana');
  await page.locator('.world-sizes').getByText('Huge').click();
  await page.screenshot({ path: info.outputPath('sizes.png') });
  await page.getByRole('button', { name: /^Open a new world/ }).click();
  await inGame(page);
  const width = () => page.evaluate(() => window.__city.size().cols);
  expect(await width()).toBe(64);
  await page.evaluate(() => {
    window.__session.dispatch({ type: 'wait', hours: 3 });
  });
  await page.waitForFunction(() => window.__session.state.hour === 9);

  await page.keyboard.press('t');
  const file = info.outputPath('world.dream');
  // The app would ask where to put it. The test answers for the player.
  await apps[0]!.evaluate(({ session }, path) => {
    session.defaultSession.on('will-download', (_, item) => item.setSavePath(path));
  }, file);
  await page.getByRole('button', { name: 'Download this world' }).click();
  await expect.poll(() => existsSync(file) && statSync(file).size > 1000).toBe(true);
  await page.waitForTimeout(300);

  // Somebody else, on another computer, with nothing but the file.
  await apps[0]!.close();
  const { page: ben } = await launch();
  await friends(ben, 'Ben');
  await ben.getByLabel('Open a world from a file').setInputFiles(file);
  await ben.getByRole('button', { name: /^Open Ana's world again/ }).click();
  await inGame(ben);
  expect(await ben.evaluate(() => window.__city.size().cols)).toBe(64);
  expect(await ben.evaluate(() => window.__session.state.hour)).toBe(9);
  expect(errors).toEqual([]);
});

test('a file that is not a world is turned away', async () => {
  const { page } = await launch();
  await friends(page, 'Ana');
  await page.getByLabel('Open a world from a file').setInputFiles({
    ...{ name: 'bad.dream', mimeType: 'application/json' },
    buffer: Buffer.from('{"game":"american-dream-world","v":1,"world":{},"life":"{}"}'),
  });
  await expect(page.getByText(/not a world from this game/)).toBeVisible();
  await expect(page.getByRole('button', { name: /again/ })).toHaveCount(0);
});

test('somebody without the game joins from a web browser', async ({ playwright }) => {
  const info = test.info();
  const { page: ana } = await launch();
  await friends(ana, 'Ana');
  await ana.getByRole('button', { name: /^Open a new world/ }).click();
  await inGame(ana);
  await ana.keyboard.press('t');
  const link = (await ana.locator('.web-link strong').textContent())!;
  expect(link).toMatch(/^http:\/\/[\d.]+:\d+$/);
  await ana.screenshot({ path: info.outputPath('link.png') });

  const browser = await playwright.chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1000, height: 760 } });
  const web = await context.newPage();
  web.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  web.on('pageerror', (e) => errors.push(e.message));
  // This computer itself, whatever network it is on.
  await web.goto(`http://127.0.0.1:${new URL(link).port}/?test`);
  await web.screenshot({ path: info.outputPath('browser-title.png') });
  await web.getByRole('button', { name: "Join Ana's world" }).click();
  await web.getByLabel('Your name').fill('Ben');
  await web.screenshot({ path: info.outputPath('browser-lobby.png') });
  await expect(web.getByText('Start a server')).toHaveCount(0);
  await web
    .getByRole('dialog')
    .getByRole('button', { name: /^Join Ana's world/ })
    .click();
  await letIn(ana);
  await inGame(web);
  await expect.poll(() => ana.evaluate(() => window.__city.seen().length)).toBe(1);
  await say(web, 'hello from a browser');
  await expect(ana.locator('.chat-lines')).toContainText('Ben: hello from a browser');
  await say(ana, 'welcome');
  await expect(web.locator('.chat-lines')).toContainText('Ana: welcome');
  await ana.screenshot({ path: info.outputPath('host.png') });
  await web.screenshot({ path: info.outputPath('browser.png') });

  // Coming back needs no second yes, and the life is still there.
  await web.evaluate(() => window.__session.dispatch({ type: 'wait', hours: 3 }));
  await web.waitForFunction(() => window.__session.state.hour === 9);
  await web.reload();
  await web.getByRole('button', { name: "Join Ana's world" }).click();
  await web.getByLabel('Your name').fill('Ben');
  await web
    .getByRole('dialog')
    .getByRole('button', { name: /^Join Ana's world/ })
    .click();
  await inGame(web);
  expect(await web.evaluate(() => window.__session.state.hour)).toBe(9);

  await apps[0]!.close();
  await expect(web.getByText(/The world was closed|connection was lost/)).toBeVisible();
  await browser.close();
  expect(errors).toEqual([]);
});

test('in a shared world the tutorial also teaches the chat', async () => {
  const { page } = await launch();
  await friends(page, 'Ana');
  await page.getByRole('button', { name: /^Open a new world/ }).click();
  const card = page.locator('.tutorial');
  await card.getByRole('button', { name: 'Show me how' }).click();
  // Windows that were never opened are not asked to be closed.
  for (const n of [1, 2, 3, 4, 6, 7, 9]) {
    await expect(card).toContainText(`${n} of 12`);
    await card.getByRole('button', { name: 'Skip this one' }).click();
  }
  await expect(card).toContainText('Press T to chat');
  await page.keyboard.press('t');
  await expect(card).toContainText('Press Esc to leave the chat box');
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  await page.getByRole('combobox', { name: 'Where to?' }).pressSequentially('shelter');
  await page.screenshot({ path: test.info().outputPath('chat.png') });
  await page.keyboard.press('Enter');
  await card.getByRole('button', { name: 'Start playing' }).click();
  await expect(card).toBeHidden();
  expect(errors).toEqual([]);
});

test('the host decides what everybody begins with, and friends decide who they are', async () => {
  const [{ page: ana }, { page: ben }] = [await launch(), await launch()];
  const bank = (page: Page) =>
    page.evaluate(() => {
      const { finance, player } = window.__session.state;
      return [finance.bank, player.job?.id ?? null, player.skills.technical];
    });
  await friends(ana, 'Ana');
  await ana.getByRole('textbox', { name: 'Everybody starts with: money' }).fill('$1,000');
  await ana.screenshot({ path: test.info().outputPath('host.png') });
  await ana.getByRole('button', { name: /^Open a new world/ }).click();
  await inGame(ana);
  expect(await bank(ana)).toEqual([100_000, null, 8]);
  // Changed from inside, for whoever comes next.
  if (!(await ana.locator('.chat').isVisible())) await ana.keyboard.press('t');
  await ana.getByRole('textbox', { name: 'New people start with: money' }).fill('5000');
  await ana.locator('.chat').getByText('A first job').click();
  await ana.screenshot({ path: test.info().outputPath('inside.png') });
  // What Ben would have had on their own does not count here. Who they are does.
  await ben.getByRole('button', { name: 'Options' }).click();
  await ben.getByRole('textbox', { name: 'Start with: money' }).fill('900000');
  await ben.getByText('The night-school student').click();
  await friends(ben, 'Ben');
  await ben.getByRole('button', { name: /^Join Ana's world/ }).click();
  await letIn(ana);
  await inGame(ben);
  expect(await bank(ben)).toEqual([500_000, 'help_desk', 36]);
  expect((await bank(ana))[0]).toBe(100_000);
  expect(errors).toEqual([]);
});
