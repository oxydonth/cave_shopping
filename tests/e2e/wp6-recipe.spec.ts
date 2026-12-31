// The everyday way through a dish on a small phone: amounts, steps, pots, plates.
// `SHOTS=<folder>` also writes screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

// A dinner of the invented week that is still to be cooked, with two pots and a garnish.
const BATCH = 'plan-1-6-dinner';
const RECIPE = `recipe/adas-polo?batch=${BATCH}`;

async function open(page: Page, route: string, text = 100) {
  await page.goto(`/?today=2027-01-06&scenario=week#/${route}`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function shot(page: Page, name: string, fullPage = false) {
  const folder = process.env['SHOTS'];
  if (!folder) return;
  if (!fullPage) return void (await page.screenshot({ path: `${folder}/${name}.png` }));
  // The shell scrolls inside <main>: make the window as tall as the page for one picture.
  const size = page.viewportSize()!;
  const more = await page.locator('main').evaluate((el) => el.scrollHeight - el.clientHeight);
  await page.setViewportSize({ width: size.width, height: size.height + more });
  await page.screenshot({ path: `${folder}/${name}.png` });
  await page.setViewportSize(size);
}

const sizes = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = [];
    const main = document.querySelector('main')!;
    if (main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > innerWidth) {
      wrong.push('sideways scrolling');
    }
    for (const target of document.querySelectorAll<HTMLElement>('button, a[href], select, input')) {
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

async function weigh(page: Page) {
  const rice = page.getByRole('group', { name: 'Rice' });
  await rice.getByLabel('Pot', { exact: true }).selectOption('pot-small');
  await rice.getByLabel(/The scale reads/).fill('1600');
  const main = page.getByRole('group', { name: 'Main pot' });
  await main.getByLabel('Pot', { exact: true }).selectOption('pot-large');
  await main.getByLabel(/The scale reads/).fill('2100');
}

test('from the amounts to the plates and "cooked"', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, RECIPE);
  await expect(page.getByRole('list', { name: 'On the plate' })).toContainText('Berberitzen');
  await page.getByRole('link', { name: 'Start cooking' }).click();

  const steps = page.getByRole('list', { name: 'Steps' }).getByRole('button');
  await steps.first().click();
  await expect(steps.first()).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(steps.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(steps.nth(1)).toHaveAttribute('aria-pressed', 'false');
  // By keyboard.
  await steps.nth(1).focus();
  await page.keyboard.press('Space');
  await expect(steps.nth(1)).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('link', { name: 'Weigh' }).click();
  await weigh(page);
  await expect(page.getByText(/780\sg.* of food/)).toBeVisible();
  await expect(page.getByText(/650\sg.* of food/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/780\sg.* of food/)).toBeVisible();
  await page.getByRole('button', { name: 'Mark as cooked' }).click();
  await expect(page.getByText(/^Cooked on/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark as cooked' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await shot(page, 'marked', true);
});

test('the screen stays on while cooking, and a refusal is said', async ({ page }) => {
  await page.addInitScript(() => {
    const asked: string[] = [];
    Object.assign(window, { asked });
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async (type: string) => {
          asked.push(type);
          return { released: asked.length === 1, release: async () => {}, addEventListener: () => {} };
        },
      },
    });
  });
  await open(page, `cook/${BATCH}`);
  await expect(page.getByText('The screen stays on while you cook.')).toBeVisible();
  // The first lock counts as dropped, as after the page was hidden.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { asked: string[] }).asked.length))
    .toBe(2);
});

test('without a wake lock the page says so', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: () => Promise.reject(new DOMException('no', 'NotAllowedError')) },
    });
  });
  await open(page, `cook/${BATCH}`);
  await expect(page.getByText('Your phone may turn the screen off.')).toBeVisible();
});

const PHONES = [
  { name: '320', width: 320, height: 568, text: 100 },
  { name: '360', width: 360, height: 640, text: 100 },
  { name: 'large-text', width: 360, height: 640, text: 200 },
];

for (const phone of PHONES) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`recipe, cooking and weighing fit ${phone.name}, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize(phone);
      const name = `${colorScheme}-${phone.name}`;
      for (const [label, route] of [
        ['recipe', RECIPE],
        ['cook', `cook/${BATCH}`],
        ['weigh', `weigh/${BATCH}`],
      ] as const) {
        await open(page, route, phone.text);
        if (label === 'cook')
          await page.getByRole('list', { name: 'Steps' }).getByRole('button').first().click();
        await shot(page, `${name}-${label}`);
        await shot(page, `${name}-${label}-full`, true);
        expect.soft(await sizes(page), label).toEqual([]);
        expect.soft(await accessibility(page), label).toEqual([]);
      }
      await weigh(page);
      await shot(page, `${name}-weighed`);
      await shot(page, `${name}-weighed-full`, true);
      expect.soft(await sizes(page), 'weighed').toEqual([]);
      expect.soft(await accessibility(page), 'weighed').toEqual([]);
    });
  }
}

test('a wrong reading and a swapped dish are said on the smallest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, `weigh/${BATCH}`);
  const rice = page.getByRole('group', { name: 'Rice' });
  await rice.getByLabel('Pot', { exact: true }).selectOption('pot-small');
  await rice.getByLabel(/The scale reads/).fill('1620 kg');
  await expect(page.getByRole('button', { name: 'Mark as cooked' })).toBeDisabled();
  await shot(page, 'wrong-reading', true);
  // The same from the cooking page.
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: 'Mark as cooked' })).toBeDisabled();
  await page.getByRole('link', { name: 'Check the scale readings' }).scrollIntoViewIfNeeded();
  await shot(page, 'wrong-reading-cook');
  expect(await sizes(page)).toEqual([]);
  expect(await accessibility(page)).toEqual([]);
  // What this phone kept was for another dish.
  await page.evaluate(
    (batch) => localStorage.setItem(`cave.cooking.${batch}`, '{"recipeId":"ash","done":[0]}'),
    BATCH,
  );
  await page.reload();
  await expect(page.getByText('Another dish now')).toBeVisible();
  await shot(page, 'swapped');
  expect(await sizes(page)).toEqual([]);
  expect(await accessibility(page)).toEqual([]);
  await page.getByRole('button', { name: 'Got it' }).click();
  // Marking moves the focus to the confirmation.
  await page.getByRole('button', { name: 'Mark as cooked' }).click();
  await expect(page.getByText(/^Cooked on/)).toBeFocused();
  // Not behind the bar and the button at the bottom.
  const onTop = (el: Element) => {
    const box = el.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
  };
  await expect.poll(() => page.getByText(/^Cooked on/).evaluate(onTop)).toBe(true);
  await shot(page, 'focused');
});
