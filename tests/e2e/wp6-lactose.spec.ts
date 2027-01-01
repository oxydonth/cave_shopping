// The version that was planned, "check the pack" and the ordinary one taken, on a small phone with large
// text, in both languages. `SHOTS=<folder>` also writes screenshots.
import { expect, test } from './fixtures.ts';
import { click, faults, open, shot, type Lang } from './looks.ts';

const CHECK: Record<Lang, RegExp> = {
  en: /check what the pack says about lactose/i,
  de: /auf der Packung nachsehen, was zur Laktose steht/i,
};

for (const lang of ['en', 'de'] as const) {
  for (const text of [100, 200]) {
    test(`version and "check the pack", ${lang}, text ${text} %`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const at = { scenario: 'checkPack', lang, text };
      for (const [name, route] of [
        ['dish', 'recipe/barley-risotto'],
        ['list', 'list'],
      ] as const) {
        await open(page, route, at);
        await expect(page.getByText(CHECK[lang]).first()).toBeVisible();
        await shot(page, `lactose-${name}-${lang}-${text}`);
        expect(await faults(page)).toEqual([]);
      }
      await open(page, 'recipe/ash', at);
      await expect(page.getByText(/Laktosefreier Joghurt/).first()).toBeVisible();
      expect(await faults(page)).toEqual([]);
    });
  }
}

const SOLD = {
  en: {
    more: /^More for .?Laktosefreier Joghurt/,
    ordinary: /^More for .?Joghurt/,
    named: /^This is for /,
    only: 'Only the ordinary one there?',
    take: 'Take the ordinary one anyway',
    back: 'Got the lactose-free one after all',
    warned: /Careful: (not for|leave out for) /,
  },
  de: {
    more: /^Mehr zu .?Laktosefreier Joghurt/,
    ordinary: /^Mehr zu .?Joghurt/,
    named: /^Das gilt für /,
    only: 'Gibt es nur das mit Laktose?',
    take: 'Trotzdem das mit Laktose nehmen',
    back: 'Doch laktosefrei bekommen',
    warned: /Achtung: (nicht für|für [^:]+ weglassen)|Achtung:/,
  },
} as const;

for (const lang of ['en', 'de'] as const) {
  for (const text of [100, 200]) {
    test(`the ordinary one taken, ${lang}, text ${text} %`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const words = SOLD[lang];
      await open(page, 'list', { scenario: 'lactoseFree', lang, text });
      await click(page.getByRole('button', { name: words.more }));
      await shot(page, `soldout-row-${lang}-${text}`);
      await click(page.getByRole('button', { name: words.only }));
      await expect(page.getByRole('button', { name: words.take })).toBeVisible();
      await shot(page, `soldout-choices-${lang}-${text}`);
      expect(await faults(page)).toEqual([]);
      // The end of the sheet, where the last two choices are.
      await page.getByRole('button', { name: words.take }).scrollIntoViewIfNeeded();
      await shot(page, `soldout-end-${lang}-${text}`);
      await click(page.getByRole('button', { name: words.take }));
      await expect(page.getByText(words.warned).first()).toBeVisible();
      await expect(page.getByRole('checkbox', { name: /Laktosefreier Joghurt/ })).toHaveCount(0);
      await shot(page, `soldout-taken-${lang}-${text}`);
      expect(await faults(page)).toEqual([]);
      // The way back on the ordinary row names the dishes it is for.
      await click(page.getByRole('button', { name: words.ordinary }).first());
      await expect(page.getByText(words.named)).toBeVisible();
      await page.getByRole('button', { name: words.back }).scrollIntoViewIfNeeded();
      await shot(page, `soldout-back-${lang}-${text}`);
      expect(await faults(page)).toEqual([]);
      await page.keyboard.press('Escape');
      // Within the same page, so that what was taken is still there.
      await page.evaluate(() => (location.hash = '#/recipe/porridge?batch=plan-1-4-breakfast'));
      await expect(page.getByRole('button', { name: words.back })).toBeVisible();
      await expect(page.getByText(words.warned).first()).toBeVisible();
      await shot(page, `soldout-dish-${lang}-${text}`);
      expect(await faults(page)).toEqual([]);
    });
  }
}
