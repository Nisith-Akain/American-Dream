/** Every screen: its buttons, its words, its contrast, and large text. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { loadGameDataFromDisk } from '../../tools/loadData.ts';
import { badText, faintText } from './audit.ts';
import {
  LIGHT,
  answerEvent,
  begin,
  goTo,
  noSideScroll,
  openWindow,
  playedBefore,
  startOptions,
  startRun,
  state,
} from './helpers.ts';

test.use(LIGHT);

const data = loadGameDataFromDisk();

const WINDOWS = ['Banking app', 'Money', 'People', 'You', 'Stores', 'News', 'More'] as const;
const menu = (page: Page, name: string): Locator =>
  page.getByRole('navigation').getByRole('button', { name, exact: true });
const closeWindows = async (page: Page): Promise<void> => {
  while ((await page.getByRole('dialog').count()) > 0) {
    await page.keyboard.press('Escape');
    await answerEvent(page);
  }
};
const endRun = async (page: Page): Promise<void> => {
  await openWindow(page, 'You');
  await page.getByRole('button', { name: 'End this run' }).click();
  await page
    .getByRole('dialog', { name: 'End this run?' })
    .getByRole('button', { name: 'End this run', exact: true })
    .click();
  await expect(page.locator('main.result')).toBeVisible();
};

const placeId = async (page: Page, name: string): Promise<string> => {
  const box = page.getByRole('combobox', { name: 'Where to?' });
  await box.fill(name);
  const key = await page
    .locator('#where-to-list [data-key^="go-"]', { hasText: name })
    .first()
    .getAttribute('data-key');
  await box.press('Escape');
  return key!.slice('go-'.length);
};

/** Opens every screen in turn and hands each to `look`. */
async function tour(page: Page, look: (name: string) => Promise<void>): Promise<void> {
  await page.goto('/?test#city=phoenix&seed=tour');
  await expect(page.getByRole('button', { name: 'Start with $0' })).toBeVisible();
  await look('title');
  await startOptions(page);
  await look('title options');
  for (const name of ['Where do these numbers come from?', 'Settings']) {
    await page.getByRole('button', { name }).click();
    await look(name);
    await page.keyboard.press('Escape');
  }
  await begin(page);
  await playedBefore(page);
  await look('game');
  for (const name of WINDOWS) {
    await openWindow(page, name);
    await look(name);
    await closeWindows(page);
  }
  await openWindow(page, 'More');
  await page.getByRole('button', { name: /^Settings/ }).click();
  await page.getByRole('checkbox', { name: 'Show how characters decide' }).check();
  await closeWindows(page);
  await openWindow(page, 'More');
  await page.getByRole('button', { name: /^How characters decide/ }).click();
  await look('debug panel');
  await closeWindows(page);
  await goTo(page, 'mouse', 'Shelter', 'shelter');
  await look('shelter');
  await page.locator('button.person').first().click();
  await look('conversation');
  await closeWindows(page);
  await openWindow(page, 'You');
  await page.getByRole('button', { name: 'End this run' }).click();
  await look('confirm end');
  await page.getByRole('button', { name: 'Keep going' }).click();
  await closeWindows(page);
  await endRun(page);
  await look('result');
}

test('every screen is free of slips and readable', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const slips: string[] = [];
  const faint: string[] = [];
  await tour(page, async (name) => {
    slips.push(...(await badText(page)).map((line) => `${name}: ${line}`));
    faint.push(...(await faintText(page)).map((line) => `${name}: ${line}`));
  });
  expect.soft(slips).toEqual([]);
  expect.soft(faint).toEqual([]);
});

test('text at 150% stays usable', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('american-dream.settings', JSON.stringify({ textSize: 150 }));
  });
  const problems: string[] = [];
  await tour(page, async (name) => {
    await noSideScroll(page, name);
    // Every button can be brought fully onto the screen.
    const cut = await page.evaluate(() => {
      const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
      return [...root.querySelectorAll('button')]
        .filter((button) => button.checkVisibility())
        .filter((button) => {
          button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          const box = button.getBoundingClientRect();
          return (
            box.left < -1 ||
            box.top < -1 ||
            box.right > innerWidth + 1 ||
            box.bottom > innerHeight + 1
          );
        })
        .map((button) => button.textContent ?? '');
    });
    problems.push(...cut.map((label) => `${name}: "${label}" is cut off`));
    if (name === 'game') {
      const room = await page.locator('.panel-body').evaluate((el) => el.clientHeight);
      const map = await page.locator('.stage').evaluate((el) => el.clientHeight);
      if (room < 100) problems.push(`only ${room}px of choices can be seen`);
      if (map < 80) problems.push(`only ${map}px of the map can be seen`);
    }
  });
  expect(problems).toEqual([]);
});

/** Everything that would change if a button did anything at all. */
const trace = (page: Page): Promise<string> =>
  page.evaluate(() =>
    JSON.stringify([
      document.getElementById('app')!.innerHTML.replace(/<div class="explanation".*?<\/div>/s, ''),
      window.__session?.state,
      window.__session?.speed,
      location.hash,
    ]),
  );
async function expectEffect(page: Page, button: Locator, name: string): Promise<void> {
  const before = await trace(page);
  await button.click();
  await expect.poll(() => trace(page), { message: `"${name}" did nothing` }).not.toBe(before);
}

test('every button on the menus does something', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await startRun(page, 'mouse', 'city=phoenix&seed=buttons');
  for (const name of ['Speed 2', 'Speed 4', 'Pause', 'Speed 1']) {
    await expectEffect(page, page.getByRole('button', { name, exact: true }), name);
  }
  for (const name of WINDOWS) {
    await expectEffect(page, menu(page, 'Options'), 'Options');
    await expectEffect(page, menu(page, name), name);
    await expectEffect(page, page.getByRole('button', { name: `Close ${name}` }), 'Close');
  }
  await openWindow(page, 'More');
  await expectEffect(page, page.getByRole('button', { name: /^Settings/ }), 'Settings');
  await closeWindows(page);
  await openWindow(page, 'More');
  await expectEffect(page, page.getByRole('button', { name: /^Where do these/ }), 'Sources');
  await closeWindows(page);
});

// Walking takes real time, so the places are shared between two tests.
for (const [half, places] of [
  [1, ['Shelter', 'County services', 'Clinic', 'Library', 'Offices', 'Bank']],
  [2, ['Labor office', 'Diner', 'Loans', 'Market', 'Motel', 'Apartments', 'Bus stop']],
] as const) {
  test(`every place button takes you there, part ${half}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop');
    test.setTimeout(180_000);
    await startRun(page, 'mouse', 'city=phoenix&seed=places');
    for (const place of places) {
      await goTo(page, 'mouse', place, await placeId(page, place));
      await expect(page.locator('.panel-title')).toHaveText(place, { timeout: 15_000 });
    }
  });
}

/** Opens every folded part of the side panel. */
const openFolds = async (page: Page): Promise<void> => {
  for (const fold of await page.locator('.panel details:not([open]) > summary').all()) {
    if (await fold.isVisible()) await fold.click();
  }
};

test('every action and person at every place does something', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(180_000);
  await startRun(page, 'mouse', 'city=phoenix&seed=places');
  const places = await page.evaluate(() => [
    ...new Set(window.__session.data.jobs.map((j) => j.place)),
  ]);
  let pressed = 0;
  for (const place of [
    ...places,
    'shelter',
    'park',
    'bank',
    'market',
    'county',
    'library',
  ] as const) {
    // Stand there, late in the morning, with money in hand.
    await page.evaluate((id) => {
      const session = window.__session;
      const now = session.engine.getState();
      session.engine.advance(24 - (now.hour % 24) + 10);
      Object.assign(now.player.needs, { food: 60, sleep: 80, health: 100, calm: 60 });
      now.player.activity = null;
      now.events.pending = null;
      now.finance.cash = 100_000_00;
      session.dispatch({ type: 'travel', place: id });
    }, place);
    await answerEvent(page);
    await openFolds(page);
    for (const button of await page.locator('.panel button.action[aria-disabled]').all()) {
      await expect(button.locator('.action-note.blocked')).not.toBeEmpty();
    }
    const labels = await page
      .locator('.panel button.action:not([aria-disabled]) .action-label')
      .allTextContents();
    // Pace changes replace the whole panel; they have their own test.
    for (const label of labels.filter((l) => !/week|month/i.test(l))) {
      await answerEvent(page);
      await openFolds(page);
      const button = page
        .locator('.panel button.action:not([aria-disabled])')
        .filter({ hasText: label })
        .first();
      if (!(await button.isVisible())) continue; // used up, or the clock moved past it
      await expectEffect(page, button, `${place}: ${label}`);
      if (/Buy this store|Run your store/.test(label)) {
        // Opens the stores, with this one unfolded.
        const stores = page.getByRole('dialog', { name: 'Stores' });
        await expect(stores.locator('details[open] button.action').first()).toBeVisible();
        await closeWindows(page);
      }
      const game = page.locator('dialog.arcade-window');
      if (await game.isVisible()) {
        // The game of this shop. Leaving it is always possible.
        await expect(game.locator('canvas')).toBeVisible();
        await closeWindows(page);
      }
      if (label === 'See what is for sale') {
        // One thing from the shelves, then back out of the shop.
        const thing = page.locator('dialog[open] button.action:not([aria-disabled])').first();
        await expectEffect(page, thing, `${place}: the first thing on the shelves`);
        await closeWindows(page);
      }
      await page.evaluate(() => {
        const { player } = window.__session.state;
        if (player.activity) window.__session.engine.advance(player.activity.hoursLeft);
      });
      pressed++;
    }
    await answerEvent(page);
    const person = page.locator('button.person').first();
    if (await person.isVisible()) {
      await expectEffect(page, person, `${place}: talk`);
      const talk = page.getByRole('dialog').last();
      const topic = talk.locator('button.action:not([aria-disabled])').first();
      if (await topic.isVisible()) await expectEffect(page, topic, `${place}: first topic`);
      await closeWindows(page);
    }
  }
  expect(pressed).toBeGreaterThan(15);
});

test('the search leaves out where you already are, and helps when nothing fits', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  await startRun(page);
  const box = page.getByRole('combobox', { name: 'Where to?' });
  const answers = page.locator('#where-to-list [data-key^="go-"]');
  await box.click();
  await expect(answers.filter({ hasText: 'Diner' })).toHaveCount(1);
  await box.fill('park');
  await expect(page.locator('[data-key="go-park"]')).toHaveCount(0);
  await box.fill('zzz');
  await expect(page.locator('.find-none')).toContainText('Try food, doctor, job or car');
  // Letters typed here are not steps, and not shortcuts either.
  const before = await page.evaluate(() => window.__city.traffic().player);
  await box.pressSequentially('wasdmj', { delay: 60 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => window.__city.traffic().player)).toEqual(before);
});

test('the buttons on the result page do something', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await startRun(page, 'mouse', 'city=phoenix&seed=again');
  await endRun(page);
  await page.getByRole('button', { name: 'Copy text' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('again');
  await page.getByRole('button', { name: 'Try this same run again' }).click();
  await expect(page.locator('.panel-title')).toHaveText('Park');
  expect((await state(page)).seed).toBe('again');
  await endRun(page);
  await page.getByRole('button', { name: 'Start a new run' }).click();
  await expect(page.getByRole('button', { name: 'Start with $0' })).toBeVisible();
  await startOptions(page);
  await expect(page.getByRole('textbox', { name: 'Seed' })).toHaveValue('');
});

// In three parts so they can run side by side.
const PARTS = 3;
for (let part = 0; part < PARTS; part++) {
  const events = data.events.filter((_, i) => i % PARTS === part);
  test(`events read cleanly and can be answered, part ${part + 1}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop');
    await startRun(page, 'mouse', 'city=detroit&seed=events');
    const faults: string[] = [];
    for (const [index, event] of events.entries()) {
      const npc = event.npc ?? (event.trigger === 'npc' ? data.npcs[0]!.id : null);
      const show = (): Promise<boolean> =>
        page.evaluate(
          ([eventId, who]) => {
            const session = window.__session;
            const now = session.engine.getState();
            if (now.ending) return false;
            Object.assign(now.player.needs, { food: 80, sleep: 80, health: 100, calm: 80 });
            now.player.activity = null;
            now.events.pending = { eventId: eventId!, hour: now.hour, npc: who ?? null };
            session.engine.advance(0);
            return true;
          },
          [event.id, npc],
        );
      // An earlier event may have ended the run.
      if (!(await show())) {
        await startRun(page, 'mouse', `city=detroit&seed=events${index}`);
        expect(await show()).toBe(true);
      }
      const sheet = page.locator('dialog.triplicate');
      await expect(sheet).toBeVisible();
      faults.push(...(await badText(page)).map((line) => `${event.id}: ${line}`));
      await sheet.locator('button.action:not([aria-disabled])').first().click();
      const carryOn = sheet.getByRole('button', { name: 'Carry on' });
      if (await carryOn.isVisible()) {
        faults.push(...(await badText(page)).map((line) => `${event.id} outcome: ${line}`));
        await carryOn.click();
      }
      await expect(sheet).toBeHidden();
    }
    // At least 60 across the three parts, which the brief asks for.
    expect(events.length).toBeGreaterThanOrEqual(20);
    expect(faults).toEqual([]);
  });
}
