// Eating out and skipping on small phones: two taps with real touches, the worker, sizes,
// contrast and keyboard. `SHOTS=<folder>` also writes screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

/** A little longer than the page ignores taps after something came up. */
const calm = (page: Page) => page.waitForTimeout(550);
const click = async (target: Locator) => {
  // First there, then calm: a week that took long to build is guarded from when it shows.
  await target.waitFor();
  await calm(target.page());
  await target.click();
};

async function open(page: Page, { scenario = 'week', text = 100, lang = 'en' } = {}) {
  if (lang === 'de') await page.addInitScript(() => localStorage.setItem('cave_shopping:lang', 'de'));
  await page.goto(`/?today=2027-01-06&shops=none&scenario=${scenario}#/week`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await calm(page);
}

async function shot(page: Page, name: string) {
  const folder = process.env['SHOTS'];
  if (folder) await page.screenshot({ path: `${folder}/${name}.png` });
}

/** What is wrong with sizes, as readable lines. */
const sizes = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = [];
    const scope = document.querySelector('dialog[open]') ?? document.querySelector('main')!;
    for (const box of [scope, ...scope.querySelectorAll('*')]) {
      // Text for screen readers only is cut off on purpose.
      if (box.closest('.hidden-label')) continue;
      if (getComputedStyle(box).overflowX !== 'visible' && box.scrollWidth > box.clientWidth + 1)
        wrong.push(`sideways: ${box.tagName}`);
    }
    if (document.documentElement.scrollWidth > innerWidth) wrong.push('sideways scrolling');
    const targets = scope.querySelectorAll<HTMLElement>('button, a[href], input:not([type=radio])');
    for (const target of targets) {
      const box = target.getBoundingClientRect();
      const name = target.getAttribute('aria-label') ?? target.textContent?.trim().slice(0, 30);
      if (box.width === 0) continue;
      if (box.width < 47.5 || box.height < 47.5)
        wrong.push(`${name}: ${Math.round(box.width)} × ${Math.round(box.height)}`);
      if (box.right > innerWidth + 0.5 || box.left < -0.5) wrong.push(`${name}: outside`);
      if (target.scrollWidth > target.clientWidth + 1 && target.tagName === 'BUTTON')
        wrong.push(`${name}: its text does not fit`);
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

const words = {
  en: {
    guests: 'Guests',
    oneGuest: '1 guest',
    noGuests: 'No guests now.',
    out: 'Eat out',
    change: 'Change',
    undo: 'Undo',
    atHome: 'Eat at home after all',
    dinner: /^Dinner/,
  },
  de: {
    guests: 'Gäste',
    oneGuest: '1 Gast',
    noGuests: 'Ohne Gäste.',
    out: 'Auswärts',
    change: 'Ändern',
    undo: 'Rückgängig',
    atHome: 'Doch zu Hause essen',
    dinner: /^Abendessen/,
  },
};
const todaySection = (page: Page) => page.locator('section[data-date="2027-01-06"]');
const header = (page: Page, lang: 'en' | 'de' = 'en') =>
  todaySection(page).getByRole('button', { name: words[lang].out, exact: true });
/** A cell of the grid, by its row and column as they are counted. */
const cell = (page: Page, row: number, column: number) =>
  page.locator('dialog[open] tbody tr').nth(row).getByRole('button').nth(column);
const bar = (page: Page) => page.locator('[role=status]').filter({ has: page.getByRole('button') });
const dinnerRow = (page: Page, lang: 'en' | 'de' = 'en') =>
  todaySection(page).getByRole('button', { name: words[lang].dinner });

test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

test('evening or the whole day out in two taps, saved with a bar; a double tap does nothing more', async ({
  page,
}) => {
  await open(page);
  for (const row of [0, 1]) {
    for (const column of [0, 1, 2]) {
      await click(header(page));
      await click(cell(page, row, column));
      await expect(bar(page).getByRole('button', { name: 'Change' })).toBeVisible();
      await expect(page.locator('dialog[open]')).toHaveCount(0);
      await click(bar(page).getByRole('button', { name: 'Undo' }));
    }
  }
  // Both taps on the header: the grid opens and nothing in it is hit.
  await calm(page);
  const at = (await header(page).boundingBox())!;
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  // Twice on a cell: one meal out, and nothing under the finger is hit.
  await calm(page);
  const target = (await cell(page, 0, 0).boundingBox())!;
  const [cx, cy] = [target.x + target.width / 2, target.y + target.height / 2];
  await page.touchscreen.tap(cx, cy);
  await page.touchscreen.tap(cx, cy);
  await expect(bar(page)).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('the built-in dishes: the worker answers, "Change" lists the ways, "Undo" gives the week back', async ({
  page,
}) => {
  await open(page, { scenario: 'real' });
  await click(page.getByRole('button', { name: 'Build a week' }));
  await click(page.getByRole('button', { name: 'Use this week' }));
  await calm(page);
  const before = await todaySection(page).innerText();
  await click(header(page));
  await click(cell(page, 1, 2));
  await expect(bar(page)).toBeVisible({ timeout: 20_000 });
  await click(bar(page).getByRole('button', { name: 'Change' }));
  await expect(page.locator('dialog[open] li').first()).toContainText('Chosen');
  await calm(page);
  await shot(page, 'real-change');
  await click(page.getByRole('button', { name: 'Close' }));
  await click(bar(page).getByRole('button', { name: 'Undo' }));
  await expect.poll(() => todaySection(page).innerText()).toBe(before);
});

test('every state for the eye', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await shot(page, '1-week-header');
  await click(header(page));
  await calm(page);
  await shot(page, '2-grid');
  await click(page.locator('dialog[open] label').filter({ hasText: 'Skip' }));
  await shot(page, '3-grid-skip');
  await click(page.locator('dialog[open] label').filter({ hasText: 'Eat out' }));
  await click(cell(page, 0, 2));
  await expect(bar(page)).toBeVisible();
  await shot(page, '4-bar');
  await click(bar(page).getByRole('button', { name: 'Change' }));
  await calm(page);
  await shot(page, '5-change');
  await page.getByRole('button', { name: /Large/ }).scrollIntoViewIfNeeded();
  await shot(page, '6-change-estimate');
  await click(page.getByRole('button', { name: 'Close' }));
  await click(header(page));
  await calm(page);
  await shot(page, '7-grid-set');
  await click(cell(page, 0, 2));
  await calm(page);
  await shot(page, '8-meal-out');
  await click(page.getByRole('button', { name: 'Close' }));
  // A whole day, after the list has a ticked row: more to tell.
  await page.evaluate(() => (location.hash = '#/list'));
  const boxes = page.getByRole('checkbox');
  await calm(page);
  for (const n of [0, 1, 2]) await click(boxes.nth(n));
  await page.evaluate(() => (location.hash = '#/week'));
  await calm(page);
  await click(header(page));
  await click(cell(page, 1, 2));
  // The bar of the evening is still up: wait for the new one.
  await expect(bar(page)).toContainText('Lentil soup');
  await shot(page, '9-bar-whole-day');
  await click(bar(page).getByRole('button', { name: 'Change' }));
  await calm(page);
  await shot(page, '10-change-after-shopping');
  await click(page.getByRole('button', { name: 'Close' }));
  await click(dinnerRow(page));
  await calm(page);
  await shot(page, '11-meal-out-again');
});

test('home again after eating out alone: the other one\u2019s dish comes first', async ({ page }) => {
  await open(page);
  await click(header(page));
  await click(cell(page, 0, 0));
  await expect(bar(page)).toBeVisible();
  await click(todaySection(page).getByRole('button', { name: /^Dinner.*out/i }));
  await click(page.getByRole('button', { name: words.en.atHome }));
  await expect(page.locator('main li').first()).toContainText(/Kim.*dish/);
  // Other dishes are still there to choose.
  expect(await page.locator('main li').count()).toBeGreaterThan(1);
  await calm(page);
  await shot(page, '13-home-again');
});

test('the meal sheet of a planned dish', async ({ page }) => {
  await open(page);
  await click(dinnerRow(page));
  await page
    .getByRole('button', { name: /Skip: / })
    .last()
    .scrollIntoViewIfNeeded();
  await shot(page, '12-meal-choices');
});

for (const lang of ['en', 'de'] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`320 px and 200 % text, ${lang}, ${colorScheme}: sizes and axe`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      for (const text of [100, 200]) {
        await page.goto('about:blank');
        await open(page, { lang, text });
        const name = `small-${lang}-${colorScheme}-${text}`;
        // With guests tonight, so that the bar has the most to say.
        await click(dinnerRow(page, lang));
        const guests = page.locator('dialog[open]').getByRole('group', { name: words[lang].guests });
        await click(guests.getByRole('button').last());
        await page.keyboard.press('Escape');
        await expect(todaySection(page)).toContainText(words[lang].oneGuest);
        await click(header(page, lang));
        await calm(page);
        expect(await sizes(page), `grid ${text}`).toEqual([]);
        expect(await accessibility(page), `grid ${text}`).toEqual([]);
        await shot(page, `${name}-grid`);
        await click(cell(page, 0, 2));
        await expect(bar(page)).toContainText(words[lang].noGuests);
        // All of it is on the screen: the words about the guests are not cut off.
        const said = (await bar(page).boundingBox())!;
        expect(said.y).toBeGreaterThanOrEqual(0);
        expect(said.y + said.height).toBeLessThanOrEqual(640);
        expect(await bar(page).evaluate((b) => b.scrollHeight - b.clientHeight)).toBeLessThanOrEqual(1);
        // The two buttons stand under the words, which have the whole width.
        const sentence = (await bar(page).locator('p').boundingBox())!;
        const button = (await bar(page).getByRole('button', { name: words[lang].change }).boundingBox())!;
        expect(button.y).toBeGreaterThanOrEqual(sentence.y + sentence.height - 1);
        expect(sentence.width).toBeGreaterThan(240);
        expect(await sizes(page), `bar ${text}`).toEqual([]);
        expect(await accessibility(page), `bar ${text}`).toEqual([]);
        await shot(page, `${name}-bar`);
        await click(bar(page).getByRole('button', { name: words[lang].change }));
        await calm(page);
        expect(await sizes(page), `change ${text}`).toEqual([]);
        expect(await accessibility(page), `change ${text}`).toEqual([]);
        await shot(page, `${name}-change`);
        await page.keyboard.press('Escape');
        await click(dinnerRow(page, lang));
        await calm(page);
        expect(await sizes(page), `meal ${text}`).toEqual([]);
        expect(await accessibility(page), `meal ${text}`).toEqual([]);
        await page.getByRole('button', { name: words[lang].atHome }).scrollIntoViewIfNeeded();
        await shot(page, `${name}-meal`);
      }
    });
  }
}

test('by keyboard: open, choose, come back, change', async ({ page }) => {
  await open(page);
  await header(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await cell(page, 0, 0).focus();
  await page.keyboard.press('Enter');
  await expect(bar(page)).toBeVisible();
  await expect(header(page)).toBeFocused();
  await bar(page).getByRole('button', { name: 'Change' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open] li').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});
