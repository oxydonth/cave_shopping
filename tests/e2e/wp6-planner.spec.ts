// "Build a week" with the built-in recipes (scenario `real`): `buildWeek` runs in a
// worker, without a connection too, and ends with its sheet.
import type { Page, Worker } from '@playwright/test';
import { TAP_MS } from '../../src/ui/base/tapGuard.ts';
import { expect, test } from './fixtures.ts';

async function open(page: Page) {
  const workers: { worker: Worker; ended: boolean }[] = [];
  page.on('worker', (worker) => {
    const one = { worker, ended: false };
    workers.push(one);
    worker.on('close', () => (one.ended = true));
  });
  await page.goto('/?today=2027-01-06&shops=none&scenario=real#/week');
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return workers;
}
const running = (workers: { ended: boolean }[]) => workers.filter((w) => !w.ended).length;

test('a real week is planned in one worker, also without a connection', async ({ page, context }) => {
  const workers = await open(page);
  // The app is stored before the connection goes.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Build a week' }).click();
  const sheet = page.getByRole('dialog');
  const use = sheet.getByRole('button', { name: 'Use this week' });
  await expect(use).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(TAP_MS + 100);
  await sheet.getByRole('button', { name: 'Another suggestion' }).click();
  await expect(use).toBeVisible({ timeout: 20_000 });
  expect(workers).toHaveLength(1);
  expect(workers[0]!.worker.url()).toContain('/assets/worker-');
  await page.waitForTimeout(TAP_MS + 100);
  await use.click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('section[data-date] li').first()).toBeVisible();
});

test.describe('with a planner that does not work', () => {
  // The stored app would answer instead of the route.
  test.use({ serviceWorkers: 'block' });

  test('closing the sheet ends the planning', async ({ page }) => {
    // A planner that never answers.
    await page.route('**/assets/worker-*.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: '' }),
    );
    const workers = await open(page);
    await page.getByRole('button', { name: 'Build a week' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Planning')).toBeVisible();
    await page.waitForTimeout(TAP_MS + 100);
    // While planning, the page answers: the sheet can be left.
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toBeHidden();
    await expect.poll(() => running(workers)).toBe(0);
  });

  test('a planner that cannot be loaded is said', async ({ page }) => {
    await page.route('**/assets/worker-*.js', (route) => route.abort());
    await open(page);
    await page.getByRole('button', { name: 'Build a week' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('alert')).toHaveText(/could not be built/);
    await expect(sheet.getByRole('button', { name: 'Build', exact: true })).toBeVisible();
  });
});
