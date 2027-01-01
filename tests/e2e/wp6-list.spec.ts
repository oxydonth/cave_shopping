// The shopping list on small phones: the everyday way, sizes, contrast and keyboard.
// `SHOTS=<folder>` also writes screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

/** A little longer than the page ignores taps after something came up. */
const calm = (page: Page) => page.waitForTimeout(550);
/** A click by somebody who has seen what there is to click. */
const click = async (target: Locator) => {
  // First there, then calm: a week that took long to build is guarded from when it shows.
  await target.waitFor();
  await calm(target.page());
  await target.click();
};

async function open(page: Page, scenario = 'week', text = 100) {
  await page.goto(`/?today=2027-01-06&scenario=${scenario}#/list`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1, name: 'List' })).toBeVisible();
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
  await click(boxOf(page, /Möhren/));
  await click(boxOf(page, /Zwiebeln · Onions|Zwiebeln Onions/).first());
  await expect(page.locator('input[type=checkbox]:checked')).toHaveCount(2);
  expect.soft(await places(page), 'nothing moves').toEqual(before);
  await shot(page, `${name}-struck`);
  await leaveAndReturn(page);
  await click(trolleyButton(page));
  await expect(trolley(page).getByRole('listitem')).toHaveCount(2);
  await shot(page, `${name}-ticked`);
  expect.soft(await buttonHeights(page), 'the two buttons').toHaveLength(1);
  await click(page.getByRole('button', { name: '+ Add' }));
  await page.getByRole('textbox').fill('Spülmittel');
  await shot(page, `${name}-add`);
  expect.soft(await sizes(page), 'add sheet').toEqual([]);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(boxOf(page, /Spülmittel/)).toBeVisible();
  await click(page.getByRole('button', { name: /More for .Eier/ }));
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

test('a second tap takes a tick back, "Done shopping" puts away', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  const rows = page.getByRole('checkbox');
  const before = await rows.count();
  await expect(page.getByRole('button', { name: /Done shopping/ })).toBeDisabled();
  await boxOf(page, /Möhren/).click();
  await expect(boxOf(page, /Möhren/)).toBeChecked();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
  await boxOf(page, /Möhren/).click();
  await expect(boxOf(page, /Möhren/)).not.toBeChecked();
  await boxOf(page, /Möhren/).click();
  await click(page.getByRole('button', { name: 'Done shopping (1)' }));
  // The plan has no shop yet: one question, among the shops that are on.
  await click(page.getByRole('button', { name: 'Aldi' }));
  await expect(rows).toHaveCount(before - 1);
  await expect(page.getByRole('status').filter({ hasText: '1 thing put away.' })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add' })).toBeFocused();
  await click(page.getByRole('button', { name: 'Undo' }));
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

test('ticked rows stay under the finger, at the end of the list too', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  await page.locator('main').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const last = page.locator('main li').last();
  const before = await places(page);
  const at = (await last.locator('label').boundingBox())!;
  const tap = () => page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await tap();
  await expect(last.getByRole('checkbox')).toBeChecked();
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
  await calm(page);
  await shot(page, 'stockup-320');
  expect.soft(await sizes(page), 'stock-up').toEqual([]);
  // The button must not squeeze the name.
  expect.soft((await page.locator('main li label').first().boundingBox())!.width).toBeGreaterThan(200);
  expect.soft(await accessibility(page), 'stock-up').toEqual([]);
  await click(page.getByRole('button', { name: 'Add to this trip' }));
  await expect(page.getByRole('radio', { name: /Stock-up/ })).toBeHidden();
  await click(page.getByRole('button', { name: 'Undo' }));
  await expect(page.getByRole('radio', { name: 'Stock-up (1)' })).toBeVisible();
});

test('taking less than asked leaves the rest on the list, a tap takes it back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  const eggs = boxOf(page, /Eier/);
  await click(page.getByRole('button', { name: /More for .Eier/ }));
  await click(page.getByRole('button', { name: /^Less: / }));
  await click(page.getByRole('button', { name: 'Got this' }));
  await expect(eggs).toHaveCount(2);
  await shot(page, 'rest-row');
  await click(eggs.first());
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
      await click(page.getByRole('button', { name: '+ Add' }));
      await page.getByRole('textbox').fill('Kerzen');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
    }
    await shot(page, `state-${scenario}`);
    expect.soft(await sizes(page)).toEqual([]);
    expect.soft(await accessibility(page)).toEqual([]);
  });
}

/** Where every row is on the screen. */
const onScreen = (page: Page) =>
  page.locator('main li').evaluateAll((rows) => rows.map((li) => Math.round(li.getBoundingClientRect().top)));
/** The upper edge of what stands under the list. */
const under = (page: Page) =>
  page.locator('main > div > div:last-child').evaluate((el) => el.getBoundingClientRect().top);

for (const lang of ['de', 'en']) {
  for (const [width, height, wanted] of [
    [320, 568, 3],
    [360, 740, 6],
  ] as const) {
    test(`${wanted} rows are seen at ${width}x${height}, ${lang}`, async ({ page }) => {
      await page.addInitScript((l) => localStorage.setItem('cave_shopping:lang', l), lang);
      await page.setViewportSize({ width, height });
      await page.goto('/?today=2027-01-06&scenario=week#/list');
      await expect(page.locator('html[data-app-ready]')).toBeAttached();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await shot(page, `rows-${lang}-${width}`);
      const edge = await under(page);
      const seen = await page
        .locator('main li')
        .evaluateAll(
          (rows, end) => rows.filter((li) => li.getBoundingClientRect().bottom <= end).length,
          edge,
        );
      expect(seen).toBeGreaterThanOrEqual(wanted);
      // The list runs on right down to the buttons: no empty strip above them.
      const add = (await page.getByRole('button', { name: /\+ (Add|Eintrag)/ }).boundingBox())!;
      expect(add.y - edge).toBeLessThanOrEqual(9);
    });
  }
}

for (const [width, height] of [
  [320, 568],
  [360, 740],
] as const) {
  test(`the bar comes and goes without moving a row, ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const main = page.locator('main');
    const toEnd = () => main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const scrolled = () => main.evaluate((el) => el.scrollTop);
    await toEnd();
    const [rows, top, edge] = [await onScreen(page), await scrolled(), await under(page)];
    await click(page.getByRole('button', { name: '+ Add' }));
    await page.getByRole('textbox').fill('Kerzen');
    await page.keyboard.press('Enter');
    await click(page.getByRole('button', { name: 'Close' }));
    const bar = page.getByRole('button', { name: 'Undo' });
    await expect(bar).toBeVisible();
    await shot(page, `bar-${width}`);
    // The list got shorter from below, and nothing in it moved.
    expect(await under(page)).toBeLessThan(edge);
    expect((await onScreen(page)).slice(0, rows.length)).toEqual(rows);
    expect(await scrolled()).toBe(top);
    await toEnd();
    const last = (await page.locator('main li').last().boundingBox())!;
    expect(last.y + last.height, 'the last row').toBeLessThanOrEqual(await under(page));
    const [shown, stood] = [await onScreen(page), await scrolled()];
    await expect(bar).toBeHidden({ timeout: 12_000 });
    await shot(page, `bar-gone-${width}`);
    expect(await onScreen(page), 'after the bar').toEqual(shown);
    expect(await scrolled()).toBe(stood);
    // The spare room goes once it is out of sight.
    await main.evaluate((el) => el.scrollBy(0, -200));
    await page.waitForTimeout(100);
    await toEnd();
    await expect.poll(() => under(page)).toBe(edge);
    const end = (await page.locator('main li').last().boundingBox())!;
    expect(edge - end.y - end.height, 'nothing left under the list').toBeLessThanOrEqual(9);
  });
}

// Real double taps: what comes up or moves must not take the second one.
test.describe('double taps', () => {
  test.use({ hasTouch: true });

  const phones = [
    { width: 320, height: 568 },
    { width: 360, height: 640 },
    { width: 412, height: 915 },
  ];
  for (const lang of ['de', 'en']) {
    for (const phone of phones) {
      for (const spot of ['bottom', 'middle', 'right'] as const) {
        test(`hit nothing by mistake: ${lang}, ${phone.width}, ${spot}`, async ({ page }) => {
          test.slow();
          await page.addInitScript((l) => localStorage.setItem('cave_shopping:lang', l), lang);
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await page.setViewportSize(phone);

          const list = async (scenario = 'week') => {
            await page.goto('about:blank');
            await page.goto(`/?today=2027-01-06&scenario=${scenario}#/list`);
            await expect(page.locator('html[data-app-ready]')).toBeAttached();
            await expect(page.getByRole('heading', { level: 1, name: /^(List|Einkauf)$/ })).toBeVisible();
            await page.evaluate(() => document.fonts.ready.then(() => undefined));
            await calm(page);
          };
          const pointOn = async (target: Locator) => {
            // A row behind the buttons is scrolled up first; nothing else moves.
            await target.evaluate((el) => {
              const footer = document.querySelector('main > div > div:last-child')!;
              if (footer.contains(el) || el.closest('dialog')) return;
              if (el.getBoundingClientRect().bottom > footer.getBoundingClientRect().top) {
                el.scrollIntoView({ block: 'center' });
              }
            });
            const box = (await target.boundingBox())!;
            return {
              x: spot === 'right' ? box.x + box.width - 4 : box.x + box.width / 2,
              y: spot === 'bottom' ? box.y + box.height - 4 : box.y + box.height / 2,
            };
          };
          /** Without waiting: as fast as a finger. */
          const touch = async (target: Locator) => {
            const { x, y } = await pointOn(target);
            await page.touchscreen.tap(x, y);
          };
          const tap = async (target: Locator) => {
            await calm(page);
            await touch(target);
          };
          const twice = async (target: Locator) => {
            await calm(page);
            const { x, y } = await pointOn(target);
            await page.touchscreen.tap(x, y);
            await page.waitForTimeout(120);
            await page.touchscreen.tap(x, y);
            await page.waitForTimeout(200);
          };
          const rows = page.getByRole('checkbox');
          const ticked = page.locator('input[type=checkbox]:checked');
          const sheet = page.getByRole('dialog');
          const done = page.getByRole('button', { name: /(Done shopping|Einkauf fertig) \(\d\)/ });
          const add = page.getByRole('button', { name: /\+ (Add|Eintrag)/ });
          const more = (name: string) =>
            page.getByRole('button', { name: new RegExp(`(More for|Mehr zu) .${name}`) });
          const footer = () =>
            page.locator('main > div > div:last-child').evaluate((el) => el.getBoundingClientRect().top);

          // Two quick taps on the lowest row in sight: ticked and taken back, no other row.
          await list();
          const edge = await footer();
          const lowest: number[] = [];
          for (const [n, row] of (await page.locator('main li label').all()).entries()) {
            const box = (await row.boundingBox())!;
            if (box.y + box.height <= edge) lowest.push(n);
          }
          expect(lowest.length, 'rows in sight').toBeGreaterThan(1);
          const label = (n: number) => page.locator('main li label').nth(n);
          await twice(label(lowest.at(-1)!));
          await expect.soft(ticked, 'a row tapped twice').toHaveCount(0);
          // Its two lowest neighbours, one after the other.
          for (const n of lowest.slice(-2)) {
            await touch(label(n));
            await page.waitForTimeout(120);
          }
          for (const n of lowest.slice(-2)) {
            await expect.soft(label(n).getByRole('checkbox'), `row ${n}`).toBeChecked();
          }
          await expect.soft(ticked).toHaveCount(2);

          // "Which shop?" takes no tap that was meant for "Done shopping".
          await list();
          const all = await rows.count();
          await tap(boxOf(page, /Möhren/));
          await twice(done);
          await expect.soft(sheet, 'which shop').toBeVisible();
          await page.keyboard.press('Escape');
          await expect.soft(rows, 'nothing booked').toHaveCount(all);

          // With the shop known it books once, and the bar's Undo is not hit.
          await list('twoShops');
          const some = await rows.count();
          await tap(boxOf(page, /Möhren/));
          await twice(done);
          await page.waitForTimeout(500);
          await expect.soft(rows, 'put away and left so').toHaveCount(some - 1);

          // The sheets that open under the finger stay open.
          await list();
          await twice(add);
          await expect.soft(sheet, 'add').toBeVisible();
          await list();
          await twice(more('Möhren'));
          await expect.soft(sheet, 'more').toBeVisible();
          await expect.soft(ticked).toHaveCount(0);

          // A sheet that closes leaves nothing to tick by mistake.
          await list();
          await tap(more('Eier'));
          await calm(page);
          await twice(page.getByRole('button', { name: /^(Got this|In den Wagen)$/ }));
          await expect.soft(sheet).toBeHidden();
          await expect.soft(ticked, 'the eggs only').toHaveCount(1);

          // The trolley opens, and nothing in it is unticked by the same finger.
          await list();
          await tap(boxOf(page, /Möhren/));
          await tap(boxOf(page, /Eier/));
          await page.evaluate(() => (location.hash = '#/week'));
          await expect(rows).toHaveCount(0);
          await page.evaluate(() => (location.hash = '#/list'));
          const trolley = page.getByRole('button', { name: /(In the trolley|Im Wagen)/ });
          await twice(trolley);
          await expect.soft(trolley).toHaveAttribute('aria-expanded', 'true');
          await expect.soft(ticked, 'still ticked').toHaveCount(2);
        });
      }
    }
  }
});
