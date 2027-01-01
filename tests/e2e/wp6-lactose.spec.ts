// The version that was planned and "check the pack", on a small phone with large text, in both
// languages. `SHOTS=<folder>` also writes screenshots.
import { expect, test } from './fixtures.ts';
import { faults, open, shot, type Lang } from './looks.ts';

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
