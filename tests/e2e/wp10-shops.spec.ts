// The comparison of shops on a small phone: "Build a week", the answer, "Use this plan" and the list,
// with typed offers. Sizes, contrast and real touches. `SHOTS=<folder>` also writes screenshots.
import type { Page } from '@playwright/test';
import type { Write } from '../../src/domain/types.ts';
import { rowId } from '../../src/sync/ids.ts';
import { expect, test } from './fixtures.ts';
import { click, faults, open, shot, type Lang } from './looks.ts';

const words = {
  en: {
    build: 'Build a week',
    use: 'Use this plan',
    undo: 'Undo',
    goTo: /Go to \W?Aldi/,
    offers: /^Offers in this plan/,
    notThis: /^Not this product: /,
  },
  de: {
    build: 'Woche planen',
    use: 'Diesen Plan nehmen',
    undo: 'Rückgängig',
    goTo: /Geht zu \W?Aldi/,
    offers: /^Angebote in diesem Plan/,
    notThis: /^Nicht dieses Produkt: /,
  },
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
  offer('o1', 'Speisezwiebeln', 179, 2500),
  offer('o2', 'Möhren', 149, 2500),
  offer('o3', 'Speisekartoffeln festkochend', 229, 2500),
  offer('o4', 'Haferflocken', 49, 500),
  // A long name, as shops print them: it must wrap.
  offer('o5', 'Frische Eier aus Bodenhaltung Größe M, 30 Stück', 529, 1740),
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

// With somebody who may not eat gluten: the row of an offer then asks to look at the pack.
const put = (page: Page) =>
  page.evaluate(async (puts) => {
    const port = (
      window as unknown as {
        fakePort: { dispatch(change: object): Promise<void>; getSnapshot(): { me: string } };
      }
    ).fakePort;
    await port.dispatch({ opId: crypto.randomUUID(), kind: 'rows', puts });
    const personId = port.getSnapshot().me;
    await port.dispatch({ opId: crypto.randomUUID(), kind: 'setLabel', personId, label: 'gluten', on: true });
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
      await click(page.getByText(say.offers));
      await expect(page.getByRole('button', { name: say.notThis }).first()).toBeVisible();
      expect(await faults(page), 'offers').toEqual([]);
      await shot(page, `wp10-offers-${lang}-${text}`);
      await click(use);
      await expect(page).toHaveURL(/#\/list$/);
      await expect(page.getByRole('button', { name: say.undo })).toBeVisible();
      await expect(page.getByRole('checkbox').first()).toBeVisible();
      expect(await faults(page), 'list').toEqual([]);
      await shot(page, `wp10-list-${lang}-${text}`);
      // The row of an offer, with the way to say that it is something else.
      await page.getByRole('button', { name: /(More for|Mehr zu) \W?Haferflocken/ }).scrollIntoViewIfNeeded();
      await shot(page, `wp10-row-${lang}-${text}`);
      await click(page.getByRole('button', { name: /(More for|Mehr zu) \W?Haferflocken/ }));
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.waitForTimeout(550);
      expect(await faults(page), 'row sheet').toEqual([]);
      await shot(page, `wp10-sheet-${lang}-${text}`);
    });
  }
}

for (const lang of ['en', 'de'] as const satisfies readonly Lang[]) {
  for (const text of [100, 200]) {
    test(`320 px, ${text} % text, ${lang}: the shops are chosen`, async ({ page }) => {
      const say =
        lang === 'en'
          ? { yours: /^Your shops/, here: /We shop here/, branch: 'Branch code' }
          : { yours: /^Eure Läden/, here: /Hier kaufen wir ein/, branch: 'Filialnummer' };
      await open(page, 'settings', { scenario: 'real', lang, text });
      await click(page.getByRole('link', { name: say.yours }));
      const kaufland = page.getByRole('region', { name: 'Kaufland' });
      const here = kaufland.getByRole('checkbox', { name: say.here });
      await expect(here).toBeChecked();
      // The made-up household knows the shop without a reader: with one it asks for the branch.
      await click(kaufland.getByRole('checkbox', { name: /automatic|automatisch/ }));
      await expect(kaufland.getByRole('textbox', { name: say.branch })).toBeVisible();
      expect(await faults(page), 'shops').toEqual([]);
      await shot(page, `wp10-shops-${lang}-${text}`);
    });
  }
}

// A title with a word that the matcher does not know: it asks, and shows the shop's own words.
const UNSURE: Write[] = [offer('q1', 'Möhren Wunderland aus deutschem Anbau, Klasse I, im Beutel', 99, 1730)];

for (const lang of ['en', 'de'] as const satisfies readonly Lang[]) {
  for (const text of [100, 200]) {
    test(`320 px, ${text} % text, ${lang}: a question about an offer`, async ({ page }) => {
      const say =
        lang === 'en'
          ? {
              wait: /offer the app is not sure of/,
              yes: /^Use it as/,
              none: 'No offer is waiting for an answer.',
            }
          : {
              wait: /nicht sicher ist/,
              yes: /^Verwenden als/,
              none: 'Kein Angebot wartet auf eine Antwort.',
            };
      await open(page, 'offers', { scenario: 'real', lang, text });
      await page.evaluate(async (puts) => {
        const port = (window as unknown as { fakePort: { dispatch(change: object): Promise<void> } })
          .fakePort;
        await port.dispatch({ opId: crypto.randomUUID(), kind: 'rows', puts });
      }, UNSURE);
      await click(page.getByRole('link', { name: say.wait }));
      const yes = page.getByRole('button', { name: say.yes }).first();
      await expect(yes).toBeVisible();
      await page.waitForTimeout(550);
      expect(await faults(page), 'question').toEqual([]);
      await shot(page, `wp10-question-${lang}-${text}`);
      await click(yes);
      await expect(page.getByText(say.none)).toBeVisible();
    });
  }
}
