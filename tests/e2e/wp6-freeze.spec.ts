// The freezer card on a small phone: on the week, and above the list after shopping.
// `SHOTS=<folder>` also writes screenshots.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { click, faults, open, shot } from './looks.ts';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

// The invented chicken is on its last day: "Use or freeze today".
const line = (page: Page) => page.getByText(/^(Freeze|Use or freeze) today: /);
const frozen = (page: Page) => page.getByRole('button', { name: 'Frozen' });

test('on the week, one tap stores it as frozen, and Undo takes it back', async ({ page }) => {
  await open(page, 'week');
  await expect(line(page)).toBeVisible();
  await shot(page, 'week');
  expect(await faults(page)).toEqual([]);
  await click(frozen(page));
  await expect(line(page)).toHaveCount(0);
  await expect(page.getByText('Stored as frozen.')).toBeVisible();
  await shot(page, 'week-stored');
  await click(page.getByRole('button', { name: 'Undo' }));
  await expect(line(page)).toBeVisible();
});

test('above the list it comes with "Done shopping"', async ({ page }) => {
  await open(page, 'list');
  await expect(page.getByRole('checkbox').first()).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await click(page.getByRole('checkbox').first());
  await click(page.getByRole('button', { name: /Done shopping/ }));
  // With rows left to buy, it asks first.
  const sure = page.getByRole('dialog');
  if (await sure.isVisible()) await click(sure.getByRole('button').first());
  await expect(line(page)).toBeVisible();
  await shot(page, 'list-done');
  expect(await faults(page)).toEqual([]);
});

test('with the largest text, in the dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, 'week', { text: 200 });
  await line(page).scrollIntoViewIfNeeded();
  await shot(page, 'week-large-dark');
  expect(await faults(page)).toEqual([]);
});
