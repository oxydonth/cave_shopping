// The comparison of shops on a small phone: "Build a week", the answer, "Use this plan" and the list,
// with typed offers. Sizes, contrast and real touches. `SHOTS=<folder>` also writes screenshots.
import type { Page } from '@playwright/test';
import type { Write } from '../../src/domain/types.ts';
import { rowId } from '../../src/sync/ids.ts';
import { expect, test } from './fixtures.ts';
import { click, faults, open, shot, type Lang } from './looks.ts';

const words = {
  en: { build: 'Build a week', use: 'Use this plan', undo: 'Undo', goTo: /Go to Aldi/ },
  de: { build: 'Woche planen', use: 'Diesen Plan nehmen', undo: 'Rückgängig', goTo: /Geht zu .?Aldi/ },
};

const offer = (id: string, title: string, priceCents: number, grams: number): Write => ({
  table: 'manual_offers',
  id,
  patch: {
    chain: 'aldi',
    title,
    priceCents,
    pack: { amount: grams, unit: 'g', loose: false },
    packCount: 1,
    packText: `${grams} g`,
    validFrom: '2027-01-04',
    validTo: '2027-01-09',
    condition: 'none',
    source: 'manual',
    fetchedAt: '2027-01-06T05:00:00.000Z',
  },
});

const PUTS: Write[] = [
  offer('o1', 'Speisezwiebeln', 39, 2500),
  offer('o2', 'Möhren', 29, 2500),
  offer('o3', 'Speisekartoffeln festkochend', 59, 2500),
  offer('o4', 'Haferflocken', 19, 500),
  ...['aldi', 'kaufland'].map((chain): Write => ({
    table: 'manual_coverage',
    id: rowId('manual_coverage', { chain, validOn: '2027-01-06' }),
    patch: {
      chain,
      validOn: '2027-01-06',
      status: 'complete',
      confirmed: true,
      checkedAt: '2027-01-06T05:00:00.000Z',
    },
  })),
];

const put = (page: Page) =>
  page.evaluate(async (puts) => {
    const port = (window as unknown as { fakePort: { dispatch(change: object): Promise<void> } }).fakePort;
    await port.dispatch({ opId: crypto.randomUUID(), kind: 'rows', puts });
  }, PUTS);

const planned = () => test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });
planned();

for (const lang of ['en', 'de'] as const satisfies readonly Lang[]) {
  for (const text of [100, 200]) {
    test(`320 px, ${text} % text, ${lang}: compare, accept and the list`, async ({ page }) => {
      const say = words[lang];
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, 'week', { scenario: 'real', lang, text });
      await put(page);
      await click(page.getByRole('button', { name: say.build }));
      const use = page.getByRole('button', { name: say.use });
      await expect(use).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole('heading', { name: say.goTo })).toBeVisible();
      expect(await faults(page), 'answer').toEqual([]);
      await shot(page, `wp10-answer-${lang}-${text}`);
      await click(use);
      await expect(page).toHaveURL(/#\/list$/);
      await expect(page.getByRole('button', { name: say.undo })).toBeVisible();
      await expect(page.getByRole('checkbox').first()).toBeVisible();
      expect(await faults(page), 'list').toEqual([]);
      await shot(page, `wp10-list-${lang}-${text}`);
    });
  }
}
