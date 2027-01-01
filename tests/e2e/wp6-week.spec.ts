// The week on a small phone: days, the meal sheet, swap, build, undo. Sizes and axe
// of the closed page are in wp6-base.spec.ts; here the states behind a tap.
// `SHOTS=<folder>` also writes screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Locator, Page } from '@playwright/test';
import { rowId } from '../../src/sync/ids.ts';
import type { FakePort } from '../../src/ui/fake/port.ts';
import { TAP_MS } from '../../src/ui/base/tapGuard.ts';
import { expect, test } from './fixtures.ts';
import { shot } from './looks.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

const PHONES = [
  { name: '320', width: 320, height: 568, text: 100 },
  { name: '360', width: 360, height: 640, text: 100 },
  { name: 'large-text', width: 360, height: 640, text: 200 },
];

async function open(page: Page, { text = 100, scenario = 'week', route = 'week' } = {}) {
  await page.goto(`/?today=2027-01-06&shops=none&scenario=${scenario}#/${route}`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** What is wrong with sizes, as readable lines. */
const sizes = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = [];
    const scope = document.querySelector('dialog[open]') ?? document.querySelector('main')!;
    for (const box of [scope, ...scope.querySelectorAll('div')]) {
      if (box.scrollWidth > box.clientWidth + 1) wrong.push('sideways scrolling');
    }
    const targets = scope.querySelectorAll<HTMLElement>(
      'button, a[href], select, summary, input:not([type=radio], [type=checkbox]), label:has(input)',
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
    return [...new Set(wrong)];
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

/** Sizes, axe and a screenshot of what is on screen now. */
async function check(page: Page, name: string) {
  const folder = process.env['SHOTS'];
  if (folder) await page.screenshot({ path: `${folder}/${name}.png` });
  expect.soft(await sizes(page), name).toEqual([]);
  expect.soft(await accessibility(page), name).toEqual([]);
}

/** A click as a person follows the one before: a quicker one in the same place is not counted. */
async function tap(target: Locator) {
  // First there, then calm: a week that took long to build is guarded from when it shows.
  await target.waitFor();
  await target.page().waitForTimeout(TAP_MS + 50);
  await target.click();
}

const today = (page: Page) => page.locator('section[data-date="2027-01-06"]');
const dinner = (page: Page) => today(page).getByRole('button', { name: /^Dinner/ });

for (const phone of PHONES) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`week, sheet, swap and build fit ${phone.name}, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize(phone);
      const name = `${phone.name}-${colorScheme}`;
      await open(page, { text: phone.text });
      await check(page, `${name}-1-week`);
      await tap(dinner(page));
      await check(page, `${name}-2-meal`);
      await tap(page.getByRole('dialog').getByRole('link', { name: 'Swap' }));
      await expect(page.getByRole('heading', { level: 1, name: 'Swap' })).toBeVisible();
      await check(page, `${name}-3-swap`);
      await tap(page.getByRole('main').getByRole('listitem').first().getByRole('button'));
      await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
      await check(page, `${name}-4-swapped`);
      await tap(page.getByRole('button', { name: 'Plan this week again' }));
      await check(page, `${name}-5-build`);
      await tap(page.getByRole('button', { name: 'Build', exact: true }));
      await expect(page.getByRole('button', { name: 'Use this week' })).toBeVisible();
      await check(page, `${name}-6-preview`);
    });
  }
}

/** Today's dinner is cooked, and then the other phone, which has not seen that, invites six. */
async function tooManyGuests(page: Page) {
  const ids = await page.evaluate(async () => {
    const port = (window as unknown as { fakePort: FakePort }).fakePort;
    const plan = planAt(port.getSnapshot());
    const meal = plan.meals.find(
      (m) => m.personId === 'person-a' && m.date === '2027-01-06' && m.slot === 'dinner',
    )!;
    const batchId = meal.batchId!;
    await port.remote({
      opId: 'far-1',
      kind: 'cookBatch',
      batches: [{ batchId, uses: [] }],
      logs: [{ batchId, group: null, cookedOn: meal.date, netGrams: null, potId: null }],
    });
    return { planId: plan.id, date: meal.date, slot: meal.slot, batchId };

    function planAt(s: ReturnType<FakePort['getSnapshot']>) {
      return s.plans.find((p) => p.meals.some((m) => m.date === '2027-01-06'))!;
    }
  });
  const put = {
    table: 'guest_meals' as const,
    id: rowId('guest_meals', ids),
    patch: { ...ids, servings: 6 },
  };
  await page.evaluate(async (row) => {
    const port = (window as unknown as { fakePort: FakePort }).fakePort;
    await port.remote({ opId: 'far-2', kind: 'rows', puts: [row] });
  }, put);
}

const SHORT = {
  en: /cooked pot does not hold enough for this meal/,
  de: /Der gekochte Topf reicht für dieses Essen nicht/,
};

for (const phone of [...PHONES, { name: '320-large-text', width: 320, height: 568, text: 200 }]) {
  for (const lang of ['en', 'de'] as const) {
    test(`a cooked pot that is too small says so at the meal, ${phone.name}, ${lang}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize(phone);
      await page.addInitScript((code) => localStorage.setItem('cave_shopping:lang', code), lang);
      // Not on the week page while the other phone writes: there it would wait behind "Show".
      await open(page, { text: phone.text, route: 'more' });
      await tooManyGuests(page);
      await page.evaluate(() => (location.hash = '#/week'));
      const row = today(page).getByRole('button', { name: SHORT[lang] });
      await row.scrollIntoViewIfNeeded();
      await check(page, `short-${phone.name}-${lang}-1-week`);
      // The whole page too: at 200% the sentence is taller than what is left of a small phone.
      await shot(page, `short-${phone.name}-${lang}-1-week`);
      await tap(row);
      const sheet = page.getByRole('dialog');
      await expect(sheet.getByRole('button', { name: /^(Less|Weniger): / })).toBeVisible();
      await sheet.getByText(SHORT[lang]).scrollIntoViewIfNeeded();
      await expect(sheet.getByText(SHORT[lang])).toBeInViewport();
      await check(page, `short-${phone.name}-${lang}-2-meal`);
    });
  }
}

test('swapping a dish and taking it back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  const before = await dinner(page).textContent();
  await tap(dinner(page));
  await tap(page.getByRole('dialog').getByRole('link', { name: 'Swap' }));
  await tap(page.getByRole('main').getByRole('listitem').first().getByRole('button'));
  await expect(dinner(page)).not.toHaveText(before!);
  await tap(page.getByRole('button', { name: 'Undo' }));
  await expect(dinner(page)).toHaveText(before!);
});

test('next week is built with two taps and can be taken back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  await tap(page.getByText('Next week', { exact: true }));
  await check(page, 'next-week-empty');
  // What is chosen on the page is used at once.
  await tap(page.getByRole('button', { name: 'Build a week' }));
  await tap(page.getByRole('button', { name: 'Use this week' }));
  await expect(page.getByRole('button', { name: /Sunday/ })).toBeVisible();
  await check(page, 'next-week');
  await tap(page.getByRole('button', { name: /Thursday/ }));
  await check(page, 'next-week-day');
  await tap(page.getByRole('button', { name: 'Undo' }));
  await expect(page.getByText('No plan for next week yet.')).toBeVisible();
});

test('another day opens with the keyboard', async ({ page }) => {
  await open(page);
  const tomorrow = page.getByRole('button', { name: /Thursday/ });
  await tomorrow.focus();
  await page.keyboard.press('Enter');
  await expect(tomorrow).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('section[data-date="2027-01-07"] li')).not.toHaveCount(0);
});

for (const { name, width, height } of PHONES.slice(0, 2)) {
  test(`back online at the end of the week, no row moves (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, { scenario: 'offline' });
    const main = page.locator('main');
    // The page hears of the scrolling with the next frame.
    await main.evaluate(async (el) => {
      el.scrollTo(0, el.scrollHeight);
      await new Promise((done) => requestAnimationFrame(done));
    });
    const rows = () =>
      page.locator('main section').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top));
    const before = await rows();
    const status = page.getByText(/No internet|Kein Internet/);
    await expect(status).toBeVisible();
    await page.evaluate(() =>
      (window as unknown as { fakePort: { set(patch: object): void } }).fakePort.set({
        sync: { server: 'ok', unsent: 0 },
      }),
    );
    await expect(status).toBeHidden();
    expect(await rows()).toEqual(before);
    // The spare room goes once it is out of sight.
    const room = () => main.evaluate((el) => el.scrollHeight);
    const tall = await room();
    await main.evaluate((el) => el.scrollBy(0, -200));
    await expect.poll(room).toBeLessThan(tall);
  });
}
