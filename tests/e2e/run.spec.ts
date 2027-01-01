/** A whole run, its link, its save, its card, and what it asks of the network. */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { loadGameDataFromDisk } from '../../tools/loadData.ts';
import {
  LIGHT,
  action,
  answerEvent,
  goTo,
  idle,
  openWindow,
  perform,
  startOptions,
  startRun,
  state,
  unfold,
  watchErrors,
} from './helpers.ts';

test.use(LIGHT);
test.skip(({ isMobile }) => isMobile);

/**
 * Gets through the years by advancing the engine, keeping the player alive and taking the first
 * open choice of every event.
 */
const liveOut = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const session = window.__session;
    for (let i = 0; i < 4000 && !session.state.ending; i++) {
      const state = session.engine.getState();
      Object.assign(state.player.needs, { food: 80, sleep: 80, health: 100, calm: 80 });
      if (state.events.pending) {
        for (let choice = 0; choice < 4 && state.events.pending; choice++) {
          session.dispatch({ type: 'choose', choice });
        }
      } else session.engine.advance(24);
    }
  });

/** Applies for dishwashing through the panel until the diner says yes. */
/** Plays "stop it in the green" as a person would: by looking at where the needle is. */
async function playTiming(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const canvas = document.querySelector<HTMLCanvasElement>('canvas.arcade')!;
        const look = (): void => {
          if (!canvas.isConnected) {
            resolve();
            return;
          }
          const row = canvas.getContext('2d')!.getImageData(0, 98, canvas.width, 1).data;
          const greens: number[] = [];
          let needle = -1;
          for (let x = 0; x < canvas.width; x++) {
            const [r, g, b] = [row[x * 4]!, row[x * 4 + 1]!, row[x * 4 + 2]!];
            if (r === 0xf2 && g === 0xb6 && b === 0x3d) needle = x;
            if (r === 0x4f && g === 0x9a && b === 0x55) greens.push(x);
          }
          const middle = (greens[0]! + greens.at(-1)!) / 2;
          if (greens.length > 0 && Math.abs(needle - middle) < 7) {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
          }
          requestAnimationFrame(look);
        };
        look();
      }),
  );
}
async function getJob(page: Page): Promise<void> {
  // The papers and clothes it takes are set up, not earned.
  await page.evaluate(() => {
    window.__session.engine.getState().player.items.push('id_card', 'work_clothes', 'phone');
  });
  await goTo(page, 'mouse', 'Diner', 'diner');
  for (let attempt = 0; attempt < 20 && !(await state(page)).player.job; attempt++) {
    await answerEvent(page);
    // Set up the next try: the diner forgets the last one, and it is mid-morning again.
    await page.evaluate(() => {
      const session = window.__session;
      const now = session.engine.getState();
      delete now.player.lastDone['applied_dishwasher'];
      now.events.pending = null;
      if (now.hour % 24 < 8 || now.hour % 24 > 15) {
        session.engine.advance((34 - (now.hour % 24)) % 24);
        now.events.pending = null;
      }
      Object.assign(now.player.needs, { food: 80, sleep: 80, health: 100, hygiene: 90, calm: 80 });
      session.engine.advance(0);
    });
    await unfold(page, 'mouse', 'Apply: Dishwasher');
    await action(page, 'Apply: Dishwasher').click();
    const interview = page.getByRole('dialog', { name: 'Interview: Dishwasher' });
    await expect(interview).toBeVisible();
    await playTiming(page);
    await expect(interview).toBeHidden();
    await idle(page);
  }
  expect((await state(page)).player.job?.id).toBe('dishwasher');
  await openWindow(page, 'You');
  await expect(page.getByRole('dialog', { name: 'You' })).toContainText('Dishwasher');
  await page.getByRole('button', { name: 'Close You' }).click();
}

test('the built game holds the same data as the files', async ({ page }) => {
  await startRun(page);
  const count = (data: ReturnType<typeof loadGameDataFromDisk>) => ({
    cities: Object.keys(data.cities).sort(),
    jobs: data.jobs.length,
    gigs: data.gigs.length,
    npcs: data.npcs.length,
    dialogue: data.dialogue.length,
    events: data.events.length,
  });
  const built = await page.evaluate(() => window.__session.data);
  expect(count(built)).toEqual(count(loadGameDataFromDisk()));
});

test('a run from title to result card, with no errors and nothing sent elsewhere', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(baseURL!) && !/^(data|blob):/.test(url)) elsewhere.push(url);
  });

  const began = Date.now();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start with $0' })).toBeEnabled();
  const loaded = Date.now() - began;
  console.log(`title screen usable after ${loaded} ms`);
  expect(loaded).toBeLessThan(3000);

  await startRun(page);
  await goTo(page, 'mouse', 'Shelter', 'shelter');
  await perform(page, 'mouse', 'free meal');
  await goTo(page, 'mouse', 'Park', 'park');
  await perform(page, 'mouse', 'Collect cans');
  await getJob(page);
  await liveOut(page);

  const result = page.locator('main.result');
  await expect(result).toBeVisible();
  await expect(result.locator('canvas.card')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(elsewhere).toEqual([]);
});

test('the card downloads as a 1200 by 630 PNG, and the link reopens the run', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await startRun(page, 'mouse', 'city=detroit&seed=card1');
  await liveOut(page);

  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download card' }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(/^american-dream-detroit-day-\d+\.png$/);
  const png = await readFile(await download.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);

  await page.getByRole('button', { name: 'Copy link to this run' }).click();
  await expect(page.getByRole('status')).toContainText('Link copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const other = await context.newPage();
  await other.goto(link);
  await expect(other.getByRole('radio', { name: /^Detroit/ })).toBeChecked();
  await startOptions(other);
  await expect(other.getByRole('textbox', { name: 'Seed' })).toHaveValue('card1');
});

test('the same link and the same clicks give the same run', async ({ browser }) => {
  const play = async (): Promise<unknown> => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await startRun(page, 'mouse', 'city=san-francisco&seed=twin');
    await goTo(page, 'mouse', 'Shelter', 'shelter');
    await perform(page, 'mouse', 'free meal');
    await goTo(page, 'mouse', 'Park', 'park');
    await perform(page, 'mouse', 'Collect cans');
    const result = await state(page);
    await context.close();
    return result;
  };
  const [first, second] = await Promise.all([play(), play()]);
  expect(second).toEqual(first);
});

for (const [name, midway] of [
  ['between actions', false],
  ['in the middle of one', true],
] as const) {
  test(`reloading ${name} and continuing loses nothing`, async ({ page }) => {
    await startRun(page);
    await goTo(page, 'mouse', 'Shelter', 'shelter');
    await perform(page, 'mouse', 'free meal');
    await goTo(page, 'mouse', 'Park', 'park');
    if (midway) {
      await page.getByRole('button', { name: 'Pause' }).click();
      await page.locator('.panel button.action').filter({ hasText: 'Collect cans' }).click();
      expect((await state(page)).player.activity).not.toBeNull();
    } else await perform(page, 'mouse', 'Collect cans');
    const before = await state(page);
    await page.reload();
    await page.getByRole('button', { name: /^Continue day 1 in Phoenix/ }).click();
    // Pause before the clock moves on.
    await page.getByRole('button', { name: 'Pause' }).click();
    const after = await state(page);
    if (midway) {
      // A little time may pass between Continue and Pause.
      expect(after.player.activity?.type).toBe(before.player.activity?.type);
    } else expect(after).toEqual(before);
  });
}

test('after a reload, your own run is not announced as one somebody sent you', async ({ page }) => {
  await startRun(page);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  await expect(page.getByText('You were sent a run')).toBeHidden({ timeout: 1000 });
});
