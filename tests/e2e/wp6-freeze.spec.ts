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

/** The invented household of `real` with minced beef bought four days ago, past our estimate. */
async function oldMince(page: Page) {
  await open(page, 'week', { scenario: 'real' });
  await page.evaluate(() => {
    const { fakePort } = window as unknown as { fakePort: { dispatch(change: unknown): Promise<void> } };
    const kept = { movedOn: null, thawedOn: null, openedOn: null, useBy: null, useByFor: null };
    const lot = { ingredientId: 'beef-mince', origin: 'bought', ref: 'e2e', number: 1, fromLot: null };
    const move = { lotId: 'lot-e2e', kind: 'add', ref: 'e2e', op: 'e2e', toLot: null };
    const bought = { ...lot, ...kept, gotOn: '2027-01-02', packGrams: 500, place: 'fridge' };
    return fakePort.dispatch({
      opId: 'e2e',
      kind: 'rows',
      puts: [
        { table: 'stock_lots', id: 'lot-e2e', patch: bought },
        { table: 'stock_moves', id: 'move-e2e', patch: { ...move, grams: 500, rough: false } },
      ],
    });
  });
}

test('an unusual date is not saved by a double Enter or a double tap', async ({ page }) => {
  await oldMince(page);
  const past = page.getByText(/our estimate/);
  await click(page.getByRole('button', { name: 'Wrong date' }));
  const field = page.getByLabel('Date on the pack');
  const save = page.getByRole('button', { name: 'Save date' });
  const yes = page.getByRole('button', { name: 'Yes, save it' });

  // In the date field: the question gets the focus, and no later Enter answers it.
  await field.fill('2027-01-18');
  await field.press('Enter');
  await expect(page.getByText(/^That is 16 days after/)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await field.press('Enter');
  await expect(yes).toBeVisible();
  await expect(past).toBeVisible();

  // Enter twice on "Save date".
  await field.fill('2027-01-19');
  await save.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^That is 17 days after/)).toBeFocused();
  await expect(past).toBeVisible();

  // A double tap on "Save date".
  await field.fill('2027-01-18');
  await save.scrollIntoViewIfNeeded();
  await page.waitForTimeout(550);
  const box = (await save.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
  await expect(yes).toBeVisible();
  await expect(past).toBeVisible();
  await shot(page, 'date-asked');
  expect(await faults(page)).toEqual([]);

  // Read, and answered.
  await click(yes);
  await expect(page.getByText(/as on the pack$/)).toBeVisible();
});
