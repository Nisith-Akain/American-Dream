/** The job button shows your jobs, and from there all the others. */
import { expect, test } from '@playwright/test';
import { LIGHT, startRun, watchErrors } from './helpers.ts';

test.use({ launchOptions: LIGHT.launchOptions });

test('someone with a job can still look through all the jobs', async ({ page }) => {
  const errors = watchErrors(page);
  await startRun(page);
  await page.evaluate(() => {
    const { player } = window.__session.state as unknown as { player: { job: object } };
    player.job = {
      id: 'dishwasher',
      startedHour: 0,
      hourlyWage: 1500,
      performance: 60,
      warnings: 0,
      daysWorked: 0,
      lastShiftDay: -1,
      unpaidGross: 0,
      lastRaiseHour: 0,
    };
    window.__session.dispatch({ type: 'set_difficulty', difficulty: 'normal' });
  });
  await page.locator('button.work').click();
  const mine = page.getByRole('dialog', { name: 'Your jobs' });
  await expect(mine).toContainText('Dishwasher');
  await mine.getByRole('button', { name: 'Explore jobs' }).click();
  const list = page.locator('dialog[open]');
  await expect(list).toContainText('Jobs you can apply for now');
  await expect(list).toContainText('Jobs to work towards');
  await expect(list).toContainText('Software developer');
  expect(errors).toEqual([]);
});
