// Sizes, contrast and keyboard of the base components and the example screens, on
// small phones in both themes. `SHOTS=<folder>` also writes screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

const SCREENS = [
  'kit',
  'week',
  'week/swap',
  'list',
  'recipe/ash',
  'cook/plan-1-3-dinner',
  'weigh/plan-1-3-dinner',
  'settings',
  'settings/foods',
  'start',
  'more',
];
const PHONES = [
  { name: '320', width: 320, height: 568, text: 100 },
  { name: '360', width: 360, height: 640, text: 100 },
  { name: 'large-text', width: 360, height: 640, text: 200 },
];

async function open(page: Page, route: string, text = 100, scenario = 'week') {
  await page.goto(`/?today=2027-01-06&scenario=${scenario}#/${route}`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** What is wrong with sizes, as readable lines. */
const sizes = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = [];
    const main = document.querySelector('main')!;
    if (main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > innerWidth) {
      wrong.push('sideways scrolling');
    }
    // While a sheet is open only what is in it can be touched.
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
  // Evaluated through the debugger, which the content policy does not limit.
  await page.evaluate(axe);
  return page.evaluate(async () => {
    const run = (window as unknown as { axe: { run(): Promise<{ violations: Violation[] }> } }).axe;
    interface Violation {
      id: string;
      nodes: { target: string[] }[];
    }
    const { violations } = await run.run();
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
}

async function shot(page: Page, name: string) {
  const folder = process.env['SHOTS'];
  if (folder) await page.screenshot({ path: `${folder}/${name}.png` });
}

for (const phone of PHONES) {
  test(`every screen fits ${phone.name}`, async ({ page }) => {
    await page.setViewportSize(phone);
    for (const route of SCREENS) {
      await open(page, route, phone.text);
      await shot(page, `${phone.name}-${route.replaceAll('/', '_')}`);
      expect.soft(await sizes(page), route).toEqual([]);
    }
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`axe finds nothing, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 360, height: 640 });
    for (const route of SCREENS) {
      await open(page, route);
      await shot(page, `${colorScheme}-${route.replaceAll('/', '_')}`);
      expect.soft(await accessibility(page), route).toEqual([]);
    }
    await open(page, 'kit');
    await page.getByRole('button', { name: /Herb and noodle soup.*560/ }).click();
    await shot(page, `${colorScheme}-sheet`);
    expect.soft(await accessibility(page), 'sheet').toEqual([]);
    expect.soft(await sizes(page), 'sheet').toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cook Herb and noodle soup' }).click();
    await shot(page, `${colorScheme}-bar`);
    expect.soft(await accessibility(page), 'bar').toEqual([]);
    expect.soft(await sizes(page), 'bar').toEqual([]);
  });
}

test('the main button and the tabs are in reach and never cover the last row', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, 'kit');
  const main = page.getByRole('button', { name: 'Cook Herb and noodle soup' });
  const tabs = page.getByRole('navigation', { name: 'Main' });
  const above = (await main.boundingBox())!;
  const bar = (await tabs.boundingBox())!;
  expect(above.y).toBeGreaterThan(568 * 0.4);
  expect(above.height).toBeGreaterThanOrEqual(56);
  expect(above.y + above.height).toBeLessThanOrEqual(bar.y);
  await page.locator('main').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const last = (await page.getByRole('button', { name: 'Add' }).boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual((await main.boundingBox())!.y);
});

test('a sheet fits large text on the smallest phone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, 'kit', 200);
  await page.getByRole('button', { name: /Herb and noodle soup.*560/ }).click();
  await shot(page, 'large-text-sheet');
  expect(await sizes(page)).toEqual([]);
  await expect(page.getByRole('button', { name: 'Swap' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('a sheet works with the keyboard and gives the focus back', async ({ page }) => {
  await open(page, 'kit');
  const row = page.getByRole('button', { name: /Herb and noodle soup.*560/ });
  await row.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: /Herb and noodle soup/ });
  await expect(sheet).toBeVisible();
  for (let n = 0; n < 8; n++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !document.activeElement?.closest('main nav, header'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(row).toBeFocused();
});

test('Undo stays in reach above an open sheet', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, 'kit');
  await page.getByRole('button', { name: 'Cook Herb and noodle soup' }).click();
  await page.getByRole('button', { name: /Herb and noodle soup.*560/ }).click();
  const sheet = page.getByRole('dialog');
  const undo = sheet.getByRole('button', { name: 'Undo' });
  // The bar from before waits: the sheet opens with its title.
  await expect(undo).toBeHidden();
  await sheet.getByRole('button', { name: 'Skip' }).click();
  await expect(undo).toBeInViewport({ ratio: 1 });
  await expect(sheet.getByRole('status')).not.toBeEmpty();
  // By keyboard.
  let found = false;
  for (let n = 0; n < 8 && !found; n++) {
    await page.keyboard.press('Tab');
    found = await undo.evaluate((el) => el === document.activeElement);
  }
  expect(found).toBe(true);
  await shot(page, 'sheet-with-bar');
  await page.keyboard.press('Enter');
  await expect(undo).toBeHidden();
});

test('long German words and the bar leave room at 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, 'kit', 200);
  await page.getByRole('button', { name: 'Cook Herb and noodle soup' }).click();
  const heights = await page.evaluate(() => {
    const footer = document.querySelector('[role=status]')!.parentElement!;
    return { main: document.querySelector('main')!.clientHeight, footer: footer.clientHeight };
  });
  await shot(page, 'large-text-bar');
  expect(heights.footer, JSON.stringify(heights)).toBeLessThanOrEqual(heights.main * 0.6);
  await page.evaluate(() => {
    const long = 'Zürcher Hähnchengeschnetzeltes mit Kartoffelpüree';
    document.querySelector('h1')!.textContent = long;
    const places = document.querySelectorAll('main li [class*=rowTitle], main [role=status] p');
    for (const place of places) place.textContent = long;
    const button = [...document.querySelectorAll('main button')].find((b) =>
      b.textContent?.startsWith('Cook '),
    )!;
    button.textContent = long;
  });
  await shot(page, 'large-text-german');
  expect(await sizes(page)).toEqual([]);
});
