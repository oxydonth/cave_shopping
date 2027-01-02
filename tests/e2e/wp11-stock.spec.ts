// The Stock tab and "What is at home?" on small phones: sizes, contrast and real touches.
// `SHOTS=<folder>` also writes screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

/** A little longer than the page ignores taps after something came up. */
const calm = (page: Page) => page.waitForTimeout(550);
const click = async (target: Locator) => {
  await target.waitFor();
  await calm(target.page());
  await target.click();
};

async function open(page: Page, path: string, { scenario = 'week', text = 100, lang = 'en' } = {}) {
  await page.goto('about:blank');
  await page.addInitScript((lang) => localStorage.setItem('cave_shopping:lang', lang), lang);
  await page.goto(`/?today=2027-01-06&scenario=${scenario}#${path}`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await calm(page);
}

/** What is wrong with sizes and for a screen reader, as readable lines; and a picture. */
async function check(page: Page, name: string) {
  await calm(page);
  const wrong = await page.evaluate(() => {
    const wrong: string[] = [];
    const scope = document.querySelector('dialog[open]') ?? document.querySelector('main')!;
    if (document.documentElement.scrollWidth > innerWidth) wrong.push('sideways scrolling');
    const targets = scope.querySelectorAll<HTMLElement>(
      'button, a[href], select, input:not([type=radio]):not([type=checkbox]), label:has(input)',
    );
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
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const { violations } = await (window as unknown as { axe: typeof import('axe-core') }).axe.run(document);
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
  const folder = process.env['SHOTS'];
  if (folder) {
    // The page scrolls inside the window: a taller one shows more of it.
    const window = page.viewportSize()!;
    const sheet = await page.locator('dialog[open]').count();
    if (!sheet) await page.setViewportSize({ width: window.width, height: 1600 });
    await page.screenshot({ path: `${folder}/${name}.png` });
    await page.setViewportSize(window);
  }
  expect([...wrong, ...violations], name).toEqual([]);
}

const things = (page: Page) => page.locator('main li button');

test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

const words = {
  en: { carrot: 'carrot', meat: 'beef mince', date: 'Change date' },
  de: { carrot: 'Möhre', meat: 'Rinderhack', date: 'Datum ändern' },
};

for (const lang of ['en', 'de'] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`320 px and 200 % text, ${lang}, ${colorScheme}: stock and entering`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      for (const text of [100, 200]) {
        const name = `stock-${lang}-${colorScheme}-${text}`;
        await open(page, '/stock', { scenario: 'real', text, lang });
        await check(page, `${name}-empty`);
        await open(page, '/stock', { text, lang });
        await check(page, `${name}-page`);
        // The chicken, which keeps until today: the most buttons.
        await click(things(page).first());
        await check(page, `${name}-sheet`);
        await click(page.locator('dialog[open]').getByRole('button', { name: words[lang].date }));
        await check(page, `${name}-sheet-date`);
        // The built-in foods, raw meat among them.
        await open(page, '/stock/enter/all', { scenario: 'real', text, lang });
        await page.getByRole('searchbox').fill(words[lang].meat);
        await check(page, `${name}-search`);
        await click(things(page).first());
        await check(page, `${name}-enter-raw`);
        await page.getByRole('searchbox').fill(words[lang].carrot);
        await click(things(page).first());
        await check(page, `${name}-enter-pieces`);
      }
    });
  }
}

test('one thing after the other, and a tap on one with Undo', async ({ page }) => {
  await open(page, '/stock', { scenario: 'real' });
  await click(page.getByRole('link', { name: 'Enter food' }));
  for (const word of ['carrot', 'rice']) {
    await page.getByRole('searchbox').fill(word);
    await click(things(page).first());
    await click(page.getByRole('button', { name: 'Add', exact: true }));
    await expect(page.getByRole('searchbox')).toHaveValue('');
  }
  await click(page.getByRole('button', { name: 'Done' }));
  await expect(things(page)).toHaveCount(2);
  // A double tap on a row opens its sheet and hits nothing in it.
  await calm(page);
  const at = (await things(page).first().boundingBox())!;
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(things(page)).toHaveCount(2);
  await click(page.locator('dialog[open]').getByRole('button', { name: 'Used up' }));
  await expect(things(page)).toHaveCount(1);
  await click(page.getByRole('button', { name: 'Undo' }));
  await expect(things(page)).toHaveCount(2);
});

test('a double tap adds nothing it was not meant to, and one tap on a date can be taken back', async ({
  page,
}) => {
  await open(page, '/stock/enter/all', { scenario: 'real' });
  const twice = async (target: Locator) => {
    await calm(page);
    const at = (await target.boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  };
  // On the food found: its card opens, and the second tap hits nothing on it.
  await page.getByRole('searchbox').fill('beef mince');
  await twice(things(page).first());
  await expect(page.getByRole('button', { name: 'Tomorrow' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Entered just now' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tomorrow' }).scrollIntoViewIfNeeded();
  await twice(page.getByRole('button', { name: 'Tomorrow' }));
  await expect(page.locator('main li')).toHaveCount(1);
  await expect(page.getByText(/Added: .*Thursday, 7 January 2027/)).toBeVisible();
  await click(page.getByRole('button', { name: 'Undo' }));
  await expect(page.locator('main li')).toHaveCount(0);
});
