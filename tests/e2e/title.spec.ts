/** The title page: the start button is there without scrolling, and the difficulty can be read. */
import { expect, test } from '@playwright/test';
import { LIGHT, noSideScroll, playedBefore, startOptions, state, watchErrors } from './helpers.ts';

test.use({ launchOptions: LIGHT.launchOptions });

test('the start button is on the first screen', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Start with/ })).toBeInViewport({ ratio: 1 });
  expect(errors).toEqual([]);
});

test('every choice can be read, chosen or not', async ({ page }) => {
  await page.goto('/');
  await startOptions(page);
  const ratios = await page.evaluate(() => {
    const light = (color: string): number => {
      const [r, g, b] = color
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map((part) => {
          const c = Number(part) / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ground = (el: Element): string => {
      const { backgroundColor } = getComputedStyle(el);
      return backgroundColor === 'rgba(0, 0, 0, 0)' ? ground(el.parentElement!) : backgroundColor;
    };
    return [
      ...document.querySelectorAll(
        '.setup label, .setup label span, .setup button, .setup p, .setup legend, .setup input',
      ),
    ]
      .filter((el) => el.checkVisibility() && !el.closest('.setup-look'))
      .map((el) => {
        const pair = [light(getComputedStyle(el).color), light(ground(el))];
        const [low, high] = pair.sort((a, b) => a - b);
        return { what: el.textContent, ratio: (high! + 0.05) / (low! + 0.05) };
      });
  });
  expect(ratios.length).toBeGreaterThan(20);
  // What small text needs to be comfortably legible.
  expect(ratios.filter(({ ratio }) => ratio < 4.5)).toEqual([]);
});

test('who you are and what you begin with is up to you', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('/?test#city=phoenix&seed=start');
  const money = page.getByRole('textbox', { name: 'Start with: money' });
  await expect(page.getByRole('radio', { name: /^Phoenix/ })).toBeChecked();
  await page.getByText('The furniture mover').click();
  await page.getByRole('button', { name: 'Next look' }).click();
  await page.screenshot({ path: info.outputPath('title.png') });
  await startOptions(page);
  await money.fill('lots');
  // Folded away again, what is wrong comes back into sight.
  await startOptions(page);
  await expect(money).toBeHidden();
  await page.getByRole('button', { name: 'Start with $0' }).click();
  // Nonsense does not start a life.
  await expect(money).toBeFocused();
  await money.fill('2,500');
  await page.getByText('A first job').click();
  await noSideScroll(page, 'title');
  await page.screenshot({ path: info.outputPath('options.png'), fullPage: true });
  await page.getByRole('button', { name: 'Start with $2,500 and a job' }).click();
  await expect(page.getByText(/bench in Phoenix with \$2,500 and a job/)).toBeVisible();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('day-one.png') });
  await page.getByRole('button', { name: 'Get up' }).click();
  await playedBefore(page);
  const { player, finance } = await state(page);
  expect(finance.bank).toBe(250_000);
  expect(player.sprite).toBe(1);
  expect(player.skills.labor).toBe(36);
  expect(player.job?.id).toBe('laborer');
  await page.screenshot({ path: info.outputPath('begun.png') });
  expect(errors).toEqual([]);
});

test('the choices are remembered, but not the seed', async ({ page }) => {
  await page.goto('/');
  await page.getByText('San Francisco', { exact: true }).click();
  await page.getByText('The line cook').click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Robin');
  await startOptions(page);
  await page.getByText('Hard', { exact: true }).click();
  await page.getByRole('button', { name: 'Roll' }).click();
  await expect(page.getByRole('textbox', { name: 'Seed' })).not.toHaveValue('');
  await page.reload();
  await expect(page.getByRole('radio', { name: /^San Francisco/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^The line cook/ })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Robin');
  await startOptions(page);
  await expect(page.getByRole('radio', { name: 'Hard' })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Seed' })).toHaveValue('');
});

test('dragging the street travels to the next city', async ({ page }) => {
  await page.goto('/?test#city=detroit&seed=drag');
  const stage = page.locator('.setup-stage');
  // On a phone the street starts below the signs.
  await stage.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await stage.boundingBox())!;
  const y = box.y + box.height * 0.75;
  const x = box.x + box.width / 2;
  await page.mouse.move(x + 120, y);
  await page.mouse.down();
  await page.mouse.move(x - 150, y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('radio', { name: /^Phoenix/ })).toBeChecked();
});

test('the life begins by itself when nobody presses the sign', async ({ page }) => {
  await page.goto('/?test#city=detroit&seed=wait');
  await page.getByRole('button', { name: 'Start with $0' }).click();
  await expect(page.getByRole('button', { name: 'Get up' })).toBeFocused();
  await expect(page.locator('.hud')).toBeVisible({ timeout: 15_000 });
  expect((await state(page)).seed).toBe('wait');
});
