// Double taps: the second of two quick taps in one place must do nothing to what has
// just appeared or changed there. One tap and two leave the same page.
import type { Locator, Page } from '@playwright/test';
import { TAP_MS } from '../../src/ui/base/tapGuard.ts';
import { expect, test } from './fixtures.ts';

const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 412, height: 915 },
];
const today = (page: Page) => page.locator('section[data-date="2027-01-06"]');

/** A click that has nothing to do with the one before. */
async function tap(target: Locator) {
  // First there, then calm: a week that took long to build is guarded from when it shows.
  await target.waitFor();
  await target.page().waitForTimeout(TAP_MS + 100);
  await target.click();
}

interface Case {
  name: string;
  scenario?: string;
  /** Up to the tap in question. Returns what is tapped. */
  to: (page: Page) => Promise<Locator>;
}

const again = async (page: Page) => {
  await tap(page.getByRole('button', { name: 'Plan this week again' }));
  await tap(page.getByRole('button', { name: 'Build', exact: true }));
  return page.getByRole('button', { name: 'Use this week' });
};
const sheetOf = async (page: Page, slot: RegExp) => {
  await tap(today(page).getByRole('button', { name: slot }).first());
  return page.getByRole('dialog');
};

const CASES: Case[] = [
  { name: '"Use this week", which becomes "Replace"', to: again },
  {
    name: '"Build a week" for next week',
    to: async (page) => {
      await tap(page.getByText('Next week', { exact: true }));
      return page.getByRole('button', { name: 'Build a week' });
    },
  },
  {
    name: '"Swap"',
    to: async (page) => (await sheetOf(page, /^Dinner/)).getByRole('link', { name: 'Swap' }),
  },
  {
    name: '"Every day"',
    to: async (page) =>
      (await sheetOf(page, /^Breakfast/)).getByRole('button', { name: /Every day for .*Robin/ }),
  },
  { name: '"Yes"', scenario: 'yesterday', to: async (page) => page.getByRole('button', { name: 'Yes' }) },
  {
    name: '"Not quite"',
    scenario: 'yesterday',
    to: async (page) => page.getByRole('button', { name: 'Not quite' }),
  },
  {
    name: '"Save" of "Not quite"',
    scenario: 'yesterday',
    to: async (page) => {
      await tap(page.getByRole('button', { name: 'Not quite' }));
      return page.getByRole('dialog').getByRole('button', { name: 'Save' });
    },
  },
  { name: 'a day header', to: async (page) => page.getByRole('button', { name: /Thursday/ }) },
  { name: 'the header of today', to: async (page) => page.getByRole('button', { name: /^.?Today/ }) },
];

/** The page after one or two taps on the same spot, 200 ms apart. */
async function after(page: Page, { scenario = 'week', to }: Case, taps: 1 | 2): Promise<string> {
  await page.goto('about:blank');
  await page.goto(`/?today=2027-01-06&shops=none&scenario=${scenario}#/week`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const target = await to(page);
  await target.waitFor();
  await page.waitForTimeout(TAP_MS + 100);
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const spot = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.mouse.click(...spot);
  if (taps === 2) {
    await page.waitForTimeout(200);
    await page.mouse.click(...spot);
  } else await page.waitForTimeout(200);
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const ticks = [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    const open = [...document.querySelectorAll('[aria-expanded]')];
    return [
      location.hash,
      document.querySelector('dialog[open]') ? 'sheet' : 'page',
      ticks.map((box) => box.checked).join(),
      open.map((one) => one.getAttribute('aria-expanded')).join(),
      document.body.innerText,
    ].join('\n');
  });
}

for (const phone of PHONES) {
  for (const one of CASES) {
    test(`a double tap on ${one.name} counts once, ${phone.width} px`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize(phone);
      const once = await after(page, one, 1);
      expect(await after(page, one, 2)).toBe(once);
    });
  }
}

test('quick taps on different rows, on plus and on minus, and keys all count', async ({ page }) => {
  await page.setViewportSize(PHONES[1]!);
  await page.goto('/?today=2027-01-06&shops=none&scenario=week#/week');
  // The lower one first: what opens below does not move the one above.
  const friday = page.getByRole('button', { name: /Friday/ });
  await friday.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await friday.click();
  await page.getByRole('button', { name: /Thursday/ }).click();
  await expect(page.locator('section[data-date="2027-01-07"] li')).not.toHaveCount(0);
  await expect(page.locator('section[data-date="2027-01-08"] li')).not.toHaveCount(0);
  await tap(today(page).getByRole('button', { name: /^Dinner/ }));
  const sheet = page.getByRole('dialog');
  const more = sheet.getByRole('button', { name: /More: .*Guests/ });
  await page.waitForTimeout(TAP_MS);
  await more.click();
  await more.click();
  await more.click();
  await sheet.getByRole('button', { name: /Less: .*Guests/ }).click();
  await expect(sheet.locator('output')).toHaveText('2');
  await more.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(sheet.locator('output')).toHaveText('4');
});

for (const phone of PHONES) {
  test(`a tapped day header stays where it is, ${phone.width} px`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto('/?today=2027-01-06&shops=none&scenario=week#/week');
    const stays = async (name: RegExp) => {
      const header = page.getByRole('button', { name });
      // Clear of the button bar, or the click itself would scroll first.
      await header.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(TAP_MS + 100);
      const before = (await header.boundingBox())!.y;
      await header.click();
      expect(Math.abs((await header.boundingBox())!.y - before)).toBeLessThan(2);
    };
    await stays(/Thursday/);
    await stays(/Saturday/);
    // Near the end of the page: closing leaves less below than was scrolled.
    await stays(/Saturday/);
    await stays(/Thursday/);
    await stays(/^.?Today/);
  });
}
