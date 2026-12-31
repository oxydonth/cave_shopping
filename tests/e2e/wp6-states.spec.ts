// privacy: sample-data. Robin and Kim and all their numbers are invented.
// The states of WP-6, section 4, and dishes this phone does not know, on small phones.
// `SHOTS=<folder>` also writes screenshots.
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { serve } from '../../tools/build/serve.mjs';
import { expect, test } from './fixtures.ts';
import { click, faults, open, shot, type Lang } from './looks.ts';
import { copyOfBuild, installed, ready } from './release/helpers.ts';

const build = fileURLToPath(new URL('../../dist-e2e/', import.meta.url));

const PHONES: { name: string; width: number; height: number; lang?: Lang; text?: number; dark?: true }[] = [
  { name: '320', width: 320, height: 568 },
  { name: '360-dark', width: 360, height: 640, dark: true },
  { name: '320-de', width: 320, height: 568, lang: 'de' },
  { name: '360-de-large', width: 360, height: 640, lang: 'de', text: 200 },
  { name: '320-large-dark', width: 320, height: 568, text: 200, dark: true },
];
const STATES = [
  'storageFull',
  'upgrade',
  'reset',
  'noHousehold',
  'wipeUnknown',
  'wrongPerson',
  'full',
  'overruled',
  'twoPlans',
  'rejected',
  'unreachable',
  'restored',
  'manyStates',
  'notices',
];

/** Where the rows stand, whatever the line below them says. */
const rows = (page: Page) =>
  page
    .locator('main li, main [data-date]')
    .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top)));
/** Whether the last row can be scrolled free of the buttons below. */
const lastRowFree = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('main')!;
    main.scrollTop = main.scrollHeight;
    const last = [...main.querySelectorAll('li')].at(-1)!.getBoundingClientRect();
    const footer = main.querySelector(':scope > div > div:last-child')!.getBoundingClientRect();
    main.scrollTop = 0;
    return last.bottom <= footer.top + 0.5;
  });

for (const phone of PHONES) {
  test.describe(`on ${phone.name}`, () => {
    test.use({ viewport: { width: phone.width, height: phone.height } });
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: phone.dark ? 'dark' : 'light' });
    });
    const say = (en: string, de: string) => (phone.lang === 'de' ? de : en);
    const at = (page: Page, route: string, scenario: string) =>
      open(page, route, { scenario, text: phone.text, lang: phone.lang });
    const look = async (page: Page, name: string) => {
      await shot(page, `${phone.name}-${name}`);
      expect.soft(await faults(page), name).toEqual([]);
    };

    test('every state explains itself', async ({ page }) => {
      test.setTimeout(60_000);
      for (const state of STATES) {
        await at(page, 'status', state);
        await look(page, state);
      }
    });

    test('a line names the state, and no row moves or is covered', async ({ page }) => {
      test.setTimeout(60_000);
      for (const route of ['week', 'list']) {
        await at(page, route, 'week');
        const calm = await rows(page);
        expect(calm.length).toBeGreaterThan(3);
        for (const state of ['storageFull', 'reset', 'full', 'rejected', 'wrongPerson']) {
          await at(page, route, state);
          await expect(page.locator('a[href*="status"]')).toBeInViewport();
          expect.soft(await rows(page), `${route}, ${state}`).toEqual(calm);
          expect.soft(await lastRowFree(page), `${route}, ${state}`).toBe(true);
        }
        await look(page, `line-${route}`);
      }
    });

    test('an unknown dish is told of on every page that shows it', async ({ page }) => {
      test.setTimeout(60_000);
      const unknown = say('Allergens unknown', 'Allergene unbekannt');
      await at(page, 'week', 'unknownDish');
      await expect(page.locator('main').getByText(unknown).first()).toBeVisible();
      await look(page, 'unknown-week');
      const day = page.locator('[data-date="2027-01-07"]');
      await click(day.getByRole('button').first());
      await click(day.getByRole('button', { name: say('Unknown dish', 'Unbekanntes Gericht') }).last());
      await expect(page.getByRole('dialog').getByText(unknown)).toBeVisible();
      await look(page, 'unknown-meal');
      await click(page.getByRole('dialog').getByRole('link', { name: say('Choose', 'Gericht wählen') }));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(say('Swap', 'Tauschen'));
      await expect(page.getByText(unknown)).toBeVisible();
      await look(page, 'unknown-swap');
      await at(page, 'list', 'unknownDish');
      await expect(page.getByText(unknown)).toBeVisible();
      await look(page, 'unknown-list');
    });

    test('signing out and deleting say what is only here', async ({ page }) => {
      test.setTimeout(60_000);
      const out = say('Sign out', 'Abmelden');
      for (const state of ['reset', 'wipeUnknown', 'manyStates', 'upgrade', 'rejected', 'signInAgain']) {
        await at(page, 'settings/account/sign-out', state);
        await look(page, `sign-out-${state}`);
        await click(page.getByRole('button', { name: out, exact: true }));
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(
          say('Really sign out?', 'Wirklich abmelden?'),
        );
        await look(page, `sign-out-sure-${state}`);
        await at(page, 'settings/account/delete', state);
        await look(page, `delete-${state}`);
      }
      await at(page, 'status', 'brokenPlan');
      await look(page, 'brokenPlan');
    });

    test('meals without a dish are fixed where they are told of', async ({ page }) => {
      test.setTimeout(60_000);
      const title = say('1 meal needs a new dish', '1 Mahlzeit braucht ein neues Gericht');
      for (const route of ['list', 'status', 'week']) {
        // Another address of the same page would keep the week as it was fixed before.
        await page.goto('about:blank');
        await at(page, route, 'brokenPlan');
        await expect(page.getByRole('heading', { name: title })).toBeVisible();
        await look(page, `gaps-${route}`);
        await click(page.getByRole('button', { name: say('Fix', 'Beheben'), exact: true }));
        await expect(page.getByText(say('The week fits again.', 'Die Woche passt wieder.'))).toBeVisible();
        await expect(page.getByRole('heading', { name: title })).toHaveCount(0);
        await look(page, `gaps-fixed-${route}`);
      }
    });

    test('the first load is waited for, and a short password is told of', async ({ page }) => {
      const heading = page.getByRole('heading', { level: 1 });
      for (const route of ['week', 'list', 'settings', 'start/ready']) {
        await at(page, route, 'arriving');
        await expect(heading).toHaveText(say('One moment', 'Einen Moment'));
      }
      await look(page, 'arriving');
      await at(page, 'week', 'arrivingFull');
      await expect(heading).toHaveText(say('How things stand', 'Stand der Dinge'));
      await look(page, 'arriving-full');
      await at(page, 'settings/account/password', 'week');
      const [now, next] = [page.locator('input').nth(0), page.locator('input').nth(1)];
      await now.fill(['any', 'word'].join('-'));
      await next.fill('x'.repeat(11));
      await click(page.getByRole('button', { name: say('Change password', 'Passwort ändern') }));
      await expect(
        page.getByText(say('needs at least 12 characters', 'braucht mindestens 12 Zeichen')),
      ).toBeVisible();
      await look(page, 'password-short');
    });

    test('questions within the page, and the app that is too old', async ({ page }) => {
      test.setTimeout(60_000);
      await at(page, 'week', 'upgradeSignedOut');
      await expect(
        page.getByRole('button', { name: say('Update now', 'Jetzt aktualisieren') }),
      ).toBeVisible();
      await look(page, 'upgrade-signed-out');
      await at(page, 'status', 'reset');
      await click(page.getByRole('button', { name: say('Erase this phone', 'Dieses Handy leeren') }));
      await look(page, 'reset-sure');
      await at(page, 'status', 'wipeUnknown');
      await click(page.getByRole('button', { name: say('Bring it back', 'Zurückholen') }));
      await look(page, 'wipe-password');
      await at(page, 'settings', 'manyStates');
      await look(page, 'settings');
      await at(page, 'more', 'week');
      await look(page, 'more');
    });
  });
}

test('the states work with the keyboard alone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, 'list', { scenario: 'wipeUnknown' });
  await page.waitForTimeout(550);
  const go = async (name: RegExp) => {
    for (let n = 0; n < 80; n++) {
      const here = await page.evaluate(() => {
        const el = document.activeElement as HTMLInputElement | null;
        return el?.labels?.[0]?.textContent ?? el?.textContent ?? '';
      });
      if (name.test(here)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`not reached with Tab: ${name}`);
  };
  await go(/^Keep the data deleted\?/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How things stand');
  await go(/^Your own password/);
  await page.keyboard.type(['any', 'word'].join('-'));
  await go(/^Keep it deleted/);
  await page.keyboard.press('Enter');
  await expect(page.getByText('the old data stays deleted')).toBeVisible();
  await go(/^Back/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('List');
});

test('a double tap on "Erase this phone" erases nothing', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, 'status', { scenario: 'reset' });
  await page.waitForTimeout(550);
  await page.getByRole('button', { name: 'Erase this phone' }).dblclick();
  await page.waitForTimeout(300);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How things stand');
  await expect(page.getByRole('button', { name: 'Erase now' })).toBeVisible();
});

test.describe('"Update now"', () => {
  const marked = (page: Page) =>
    page.evaluate(() => (window as unknown as { old?: boolean }).old).catch(() => true);

  /** The app as installed on a phone, on a page that this visit is known by. */
  async function start(page: Page, url: string) {
    await installed(page, url);
    await page.goto(`${url}/?today=2027-01-06&scenario=upgrade#/status`);
    await ready(page);
    await page.evaluate(() => ((window as unknown as { old: boolean }).old = true));
  }

  test('says that there is no newer app, or that nobody can tell', async ({ page }) => {
    const server = await serve({ dir: copyOfBuild(build) });
    let open = true;
    try {
      await start(page, server.url);
      const button = page.getByRole('button', { name: 'Update now' });
      const before = (await button.boundingBox())!.y;
      await click(button);
      await expect(page.getByText('There is no newer version yet.')).toBeVisible();
      expect((await button.boundingBox())!.y).toBe(before);
      expect(await marked(page)).toBe(true);
      await server.close();
      open = false;
      await click(button);
      await expect(page.getByText('could not be loaded now')).toBeVisible();
      expect(await marked(page)).toBe(true);
    } finally {
      if (open) await server.close();
    }
  });

  test('lets a newer app in that nobody had looked for yet', async ({ page }) => {
    const served = copyOfBuild(build);
    const server = await serve({ dir: served });
    try {
      await start(page, server.url);
      appendFileSync(path.join(served, 'sw.js'), '\n// The next release.\n');
      await click(page.getByRole('button', { name: 'Update now' }));
      await expect.poll(() => marked(page)).toBe(undefined);
      await ready(page);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('How things stand');
    } finally {
      await server.close();
    }
  });
});
