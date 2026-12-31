// A bar that comes or goes never moves what is in an open sheet, and covers no button:
// the next tap meant for a button lands on that button.
import type { Page } from '@playwright/test';
import { TAP_MS } from '../../src/ui/base/tapGuard.ts';
import { expect, test } from './fixtures.ts';

// Longer than a bar stays.
const BAR_GONE = 10_000;
const PHONES = [
  { width: 360, height: 640 },
  { width: 412, height: 915 },
];
const today = (page: Page) => page.locator('section[data-date="2027-01-06"]');
const bar = (page: Page) => page.getByRole('dialog').getByRole('status').filter({ hasText: 'Undo' });
/** Past the guard against double taps and the list's own pause after a change. */
const settle = (page: Page) => page.waitForTimeout(TAP_MS + 100);

/** Where the title and every control of the open sheet are, the bar's own aside. */
const places = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('dialog[open] :is(h2, button, a, input, output)')]
      .filter((el) => !el.closest('[role="status"]'))
      .map((el) => {
        const box = el.getBoundingClientRect();
        return `${el.tagName} ${Math.round(box.x)} ${Math.round(box.y)}`;
      }),
  );

/** The controls of the sheet that the bar lies over. */
const covered = (page: Page) =>
  page.evaluate(() => {
    const own = document.querySelector('dialog[open] [role="status"]')!;
    const over = own.firstElementChild!.getBoundingClientRect();
    return [...document.querySelectorAll('dialog[open] :is(button, a, input)')]
      .filter((el) => !own.contains(el))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        // As far as it shows: what has scrolled out of its frame is not covered.
        let [top, bottom] = [box.top, box.bottom];
        for (let frame = el.parentElement; frame?.closest('dialog'); frame = frame.parentElement) {
          if (getComputedStyle(frame).overflowY === 'visible') continue;
          const room = frame.getBoundingClientRect();
          [top, bottom] = [Math.max(top, room.top), Math.min(bottom, room.bottom)];
        }
        return top < bottom && top < over.bottom && bottom > over.top;
      })
      .map((el) => el.textContent);
  });

async function open(page: Page, hash: string, scenario = 'week') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto(`/?today=2027-01-06&scenario=${scenario}${hash}`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await settle(page);
}

for (const phone of PHONES) {
  test(`guests: no bar, and plus stays under the finger, ${phone.width} px`, async ({ page }) => {
    await page.setViewportSize(phone);
    await open(page, '#/week');
    await today(page)
      .getByRole('button', { name: /^Dinner/ })
      .click();
    await settle(page);
    const sheet = page.getByRole('dialog');
    const more = sheet.getByRole('button', { name: /More: .*Guests/ });
    const before = await places(page);
    await more.click();
    await expect(sheet.locator('output')).toHaveText('1');
    await settle(page);
    await expect(bar(page)).toHaveCount(0);
    expect(await places(page)).toEqual(before);
  });

  test(`the bar of "Add" moves nothing in its sheet, ${phone.width} px`, async ({ page }) => {
    await page.setViewportSize(phone);
    await open(page, '#/list');
    await page.getByRole('button', { name: '+ Add' }).click();
    await settle(page);
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('textbox').fill('Candles');
    const before = await places(page);
    await sheet.getByRole('textbox').press('Enter');
    await expect(bar(page)).toHaveCount(1);
    expect(await places(page)).toEqual(before);
    expect(await covered(page)).toEqual([]);
    await page.clock.fastForward(BAR_GONE);
    await expect(bar(page)).toHaveCount(0);
    expect(await places(page)).toEqual(before);
  });

  test(`a bar that leaves a meal sheet moves nothing, ${phone.width} px`, async ({ page }) => {
    await page.setViewportSize(phone);
    await open(page, '#/week');
    await today(page)
      .getByRole('button', { name: /^Breakfast/ })
      .first()
      .click();
    await settle(page);
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: /Every day for .*Robin/ }).click();
    await expect(bar(page)).toHaveCount(1);
    await settle(page);
    expect(await covered(page)).toEqual([]);
    const before = await places(page);
    await page.clock.fastForward(BAR_GONE);
    await expect(bar(page)).toHaveCount(0);
    expect(await places(page)).toEqual(before);
  });
}

for (const phone of [{ width: 320, height: 568 }, ...PHONES]) {
  test(`the bar stays over the title in German at 200% text, ${phone.width} px`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('cave_shopping:lang', 'de'));
    await page.setViewportSize(phone);
    await open(page, '#/week');
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    const breakfast = today(page).getByRole('button', { name: /^Frühstück/ });
    await breakfast.click();
    await settle(page);
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: /^Täglich für .*Robin/ }).click();
    const undo = sheet.getByRole('button', { name: 'Rückgängig' });
    await expect(undo).toBeVisible();
    expect(await covered(page)).toEqual([]);
    const title = (await sheet.locator('h2').locator('..').boundingBox())!;
    const button = (await undo.boundingBox())!;
    expect(button.y + button.height).toBeLessThanOrEqual(title.y + title.height);
  });
}

const NAV = [
  {
    name: 'list',
    hash: '#/list',
    sheet: (page: Page) => page.getByRole('button', { name: '+ Add' }),
  },
  {
    name: 'week',
    hash: '#/week',
    sheet: (page: Page) => today(page).getByRole('button', { name: /^Dinner/ }),
  },
];

for (const { name, hash, sheet } of NAV) {
  test(`a tab tapped right after "Close" counts, ${name}`, async ({ page }) => {
    await page.setViewportSize(PHONES[0]!);
    await open(page, hash);
    await sheet(page).click();
    await settle(page);
    // At its left end; the tab is the last one, far from there.
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Close' })
      .click({ position: { x: 20, y: 24 } });
    await page.waitForTimeout(150);
    await page.getByRole('link', { name: 'More' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
  });
}

for (const hash of ['#/list', '#/week']) {
  test(`losing the connection moves no row, ${hash}`, async ({ page }) => {
    await page.setViewportSize(PHONES[0]!);
    const rows = () =>
      page
        .locator('main li, main section[data-date]')
        .evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().y)));
    await open(page, hash);
    const online = await rows();
    await page.goto('about:blank');
    await open(page, hash, 'offline');
    await expect(page.getByText(/No internet|Offline/)).toBeInViewport();
    expect(await rows()).toEqual(online);
  });
}
