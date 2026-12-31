// The shopping list on small phones: the everyday way, sizes, contrast and keyboard.
// `SHOTS=<folder>` also writes screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

async function open(page: Page, scenario = 'week', text = 100) {
  await page.goto(`/?today=2027-01-06&scenario=${scenario}#/list`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1, name: 'List' })).toBeVisible();
  await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function shot(page: Page, name: string) {
  const folder = process.env['SHOTS'];
  if (folder) await page.screenshot({ path: `${folder}/${name}.png` });
}

/** What is wrong with sizes, as readable lines. */
const sizes = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = [];
    const main = document.querySelector('main')!;
    if (main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > innerWidth) {
      wrong.push('sideways scrolling');
    }
    const scope = document.querySelector('dialog[open]') ?? document;
    const targets = scope.querySelectorAll<HTMLElement>(
      'button, a[href], select, input:not([type=radio], [type=checkbox]), label:has(input)',
    );
    for (const target of targets) {
      const box = target.getBoundingClientRect();
      const name = target.getAttribute('aria-label') ?? target.textContent?.trim().slice(0, 30);
      if (box.width === 0) continue;
      if (box.width < 47.5 || box.height < 47.5) {
        wrong.push(`${name}: ${Math.round(box.width)} × ${Math.round(box.height)}`);
      }
      if (box.right > innerWidth + 0.5 || box.left < -0.5) wrong.push(`${name}: outside`);
    }
    return wrong;
  });

async function accessibility(page: Page) {
  await page.evaluate(axe);
  return page.evaluate(async () => {
    interface Violation {
      id: string;
      nodes: { target: string[] }[];
    }
    const run = (window as unknown as { axe: { run(): Promise<{ violations: Violation[] }> } }).axe;
    const { violations } = await run.run();
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
}

const boxOf = (page: Page, name: RegExp) => page.getByRole('checkbox', { name });
const trolley = (page: Page) => page.getByRole('list', { name: /In the trolley/ });
const trolleyButton = (page: Page) => page.getByRole('button', { name: /In the trolley/ });
/** The heights of "+ Add" and "Done shopping", each once. */
const buttonHeights = async (page: Page) => {
  const buttons = [/\+ Add/, /Done shopping/].map((name) => page.getByRole('button', { name }));
  const boxes = await Promise.all(buttons.map((b) => b.boundingBox()));
  return [...new Set(boxes.map((b) => Math.round(b!.height)))];
};

/** To another page of the app and back, without loading it again. */
async function leaveAndReturn(page: Page) {
  await page.evaluate(() => (location.hash = '#/week'));
  await expect(page.getByRole('heading', { level: 1, name: 'List' })).toBeHidden();
  await page.evaluate(() => (location.hash = '#/list'));
  await expect(page.getByRole('heading', { level: 1, name: 'List' })).toBeVisible();
}

/** Where every row is, from the top of the list. */
const places = (page: Page) =>
  page
    .locator('main')
    .evaluate((main) =>
      [...main.querySelectorAll('li')].map((li) =>
        Math.round(li.getBoundingClientRect().top + main.scrollTop),
      ),
    );

/** Ticks two things, adds one by hand and changes an amount. */
async function shopALittle(page: Page, name: string) {
  const before = await places(page);
  await boxOf(page, /Möhren/).click();
  await boxOf(page, /Zwiebeln · Onions|Zwiebeln Onions/)
    .first()
    .click();
  await expect(page.getByRole('status').filter({ hasText: 'in the trolley' })).toBeVisible();
  expect.soft(await places(page), 'nothing moves').toEqual(before);
  await shot(page, `${name}-struck`);
  await leaveAndReturn(page);
  await trolleyButton(page).click();
  await expect(trolley(page).getByRole('listitem')).toHaveCount(2);
  await shot(page, `${name}-ticked`);
  expect.soft(await buttonHeights(page), 'the two buttons').toHaveLength(1);
  await page.getByRole('button', { name: '+ Add' }).click();
  await page.getByRole('textbox').fill('Spülmittel');
  await shot(page, `${name}-add`);
  expect.soft(await sizes(page), 'add sheet').toEqual([]);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(boxOf(page, /Spülmittel/)).toBeVisible();
  await page.getByRole('button', { name: /More for .Eier/ }).click();
  await shot(page, `${name}-amount`);
  expect.soft(await sizes(page), 'amount sheet').toEqual([]);
  expect.soft(await accessibility(page), 'amount sheet').toEqual([]);
  await page.keyboard.press('Escape');
}

const PHONES = [
  { name: '320', width: 320, height: 568, text: 100 },
  { name: '360', width: 360, height: 640, text: 100 },
  { name: 'large-text', width: 360, height: 640, text: 200 },
];

for (const phone of PHONES) {
  test(`the list fits ${phone.name}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(phone);
    await open(page, 'week', phone.text);
    await shot(page, `list-${phone.name}`);
    expect.soft(await sizes(page), 'list').toEqual([]);
    await shopALittle(page, `list-${phone.name}`);
    expect.soft(await sizes(page), 'after ticking').toEqual([]);
    await page.locator('main').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await shot(page, `list-${phone.name}-end`);
    // The last row is free of the bar and the buttons.
    const last = (await page.locator('main li').last().boundingBox())!;
    const add = (await page.getByRole('button', { name: '+ Add' }).boundingBox())!;
    expect.soft(last.y + last.height, 'last row').toBeLessThanOrEqual(add.y);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`axe finds nothing on the list, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page);
    await shot(page, `list-${colorScheme}`);
    expect.soft(await accessibility(page), 'list').toEqual([]);
    await shopALittle(page, `list-${colorScheme}`);
    expect.soft(await accessibility(page), 'after ticking').toEqual([]);
  });
}

test('one tap ticks, Undo takes it back, "Done shopping" puts away', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  const rows = page.getByRole('checkbox');
  const before = await rows.count();
  await expect(page.getByRole('button', { name: /Done shopping/ })).toBeDisabled();
  await boxOf(page, /Möhren/).click();
  await expect(boxOf(page, /Möhren/)).toBeChecked();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(boxOf(page, /Möhren/)).not.toBeChecked();
  await boxOf(page, /Möhren/).click();
  await page.getByRole('button', { name: 'Done shopping (1)' }).click();
  // The plan has no shop yet: one question, among the shops that are on.
  await page.getByRole('button', { name: 'Aldi' }).click();
  await expect(rows).toHaveCount(before - 1);
  await expect(page.getByRole('status').filter({ hasText: '1 thing put away.' })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add' })).toBeFocused();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows).toHaveCount(before);
  await expect(boxOf(page, /Möhren/)).toBeChecked();
});

test('the list works with the keyboard', async ({ page }) => {
  await open(page);
  const first = page.getByRole('checkbox').first();
  await first.focus();
  await page.keyboard.press('Space');
  await expect(first).toBeChecked();
  await expect(first).toBeFocused();
  await page.keyboard.press('Space');
  await expect(first).not.toBeChecked();
});

test('ticked rows stay under the finger, the last one free of the bar', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  await page.locator('main').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const last = page.locator('main li').last();
  const before = await places(page);
  const at = (await last.locator('label').boundingBox())!;
  const tap = () => page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await tap();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await shot(page, 'last-row-ticked');
  expect(await places(page)).toEqual(before);
  // The same place still is the same row.
  await tap();
  await expect(last.getByRole('checkbox')).not.toBeChecked();
});

test('the stock-up list and "Add to this trip" fit a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await page.getByRole('radio', { name: 'Stock-up (1)' }).check({ force: true });
  await shot(page, 'stockup-320');
  expect.soft(await sizes(page), 'stock-up').toEqual([]);
  // The button must not squeeze the name.
  expect.soft((await page.locator('main li label').first().boundingBox())!.width).toBeGreaterThan(200);
  expect.soft(await accessibility(page), 'stock-up').toEqual([]);
  await page.getByRole('button', { name: 'Add to this trip' }).click();
  await expect(page.getByRole('radio', { name: /Stock-up/ })).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('radio', { name: 'Stock-up (1)' })).toBeVisible();
});

test('taking less than asked leaves the rest on the list, Undo takes both back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  const eggs = boxOf(page, /Eier/);
  await page.getByRole('button', { name: /More for .Eier/ }).click();
  await page.getByRole('button', { name: /^Less: / }).click();
  await page.getByRole('button', { name: 'Got this' }).click();
  await expect(eggs).toHaveCount(2);
  await shot(page, 'rest-row');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(eggs).toHaveCount(1);
  await expect(eggs).not.toBeChecked();
});

for (const scenario of ['twoShops', 'nextWeek', 'noPlan', 'offline', 'twoPlans']) {
  test(`the list in the state ${scenario}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page, scenario);
    // The fake state is derived only after a first change.
    if (scenario === 'nextWeek') {
      await page.getByRole('button', { name: '+ Add' }).click();
      await page.getByRole('textbox').fill('Kerzen');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
    }
    await shot(page, `state-${scenario}`);
    expect.soft(await sizes(page)).toEqual([]);
    expect.soft(await accessibility(page)).toEqual([]);
  });
}
