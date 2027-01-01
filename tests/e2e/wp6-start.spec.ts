// privacy: sample-data. Robin and Kim and all their numbers are invented.
// The first start and the settings on small phones, with the invented Robin and Kim.
// `SHOTS=<folder>` also writes screenshots.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { click, faults, open, shot, type Lang } from './looks.ts';

const WORDS = {
  en: {
    name: 'Name for signing in',
    password: 'Password',
    signIn: 'Sign in',
    iAm: /^I am .*Robin/,
    kcal: 'Calories a day',
    next: 'Next',
    nuts: /^Nuts/,
    none: 'None of these',
    region: 'Public holidays of',
    later: 'Later',
    week: 'To the first week',
  },
  de: {
    name: 'Name zum Anmelden',
    password: 'Passwort',
    signIn: 'Anmelden',
    iAm: /^Ich bin .*Robin/,
    kcal: 'Kalorien am Tag',
    next: 'Weiter',
    nuts: /^Nüsse/,
    none: 'Nichts davon',
    region: 'Feiertage von',
    later: 'Später',
    week: 'Zur ersten Woche',
  },
};

/** From signing in to "Ready"; `look` sees every page. */
async function firstStart(page: Page, lang: Lang, look: (name: string) => Promise<void>) {
  const w = WORDS[lang];
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' });
  /** Waits for this page, or `look` would still see the one before. */
  const at = (n: number) => expect(page.getByText(new RegExp(`^${n} (of|von) 9$`))).toBeVisible();
  await look('1-sign-in');
  await page.getByLabel(w.name).fill('robin');
  await page.getByLabel(w.password, { exact: true }).fill(['any', 'word'].join('-'));
  await click(button(w.signIn));
  await click(page.getByText('Robin', { exact: true }));
  await look('2-i-am');
  await click(button(w.iAm));
  await page.getByLabel(w.kcal).fill('2300');
  await look('3-target');
  await click(button(w.next));
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Kim');
  await page.getByLabel(w.kcal).fill('1900');
  await click(button(w.next));
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Robin');
  await page.getByRole('checkbox', { name: w.nuts }).check();
  await look('4-rules');
  await click(button(w.next));
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Kim');
  await page.getByRole('checkbox', { name: w.none }).check();
  await click(button(w.next));
  await at(5);
  await look('5-foods');
  await click(button(w.next));
  await at(6);
  await look('6-pots');
  await click(button(w.later));
  await at(7);
  await page.getByLabel(w.region).selectOption('BY');
  await look('7-shopping');
  await click(button(w.next));
  await at(8);
  await look('8-freezer');
  await click(button(w.next));
  await at(9);
  await look('9-home');
  await click(button(w.later));
  await expect(page.getByRole('link', { name: w.week })).toBeVisible();
  await look('10-ready');
}

const PHONES = [
  { name: '320', width: 320, height: 568, text: 100, lang: 'en', colorScheme: 'light' },
  { name: '360-dark', width: 360, height: 640, text: 100, lang: 'en', colorScheme: 'dark' },
  { name: '320-de', width: 320, height: 568, text: 100, lang: 'de', colorScheme: 'light' },
  { name: '360-de-large', width: 360, height: 640, text: 200, lang: 'de', colorScheme: 'light' },
  { name: '320-de-large-dark', width: 320, height: 568, text: 200, lang: 'de', colorScheme: 'dark' },
] as const;

for (const phone of PHONES) {
  test(`the first start fits ${phone.name}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: phone.colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize(phone);
    await open(page, 'week', { scenario: 'firstStart', text: phone.text, lang: phone.lang });
    await firstStart(page, phone.lang, async (name) => {
      await shot(page, `start-${phone.name}-${name}`);
      expect.soft(await faults(page), name).toEqual([]);
    });
  });
}

const SETTINGS = [
  'settings',
  'settings/person/person-a',
  'settings/person/person-a/name',
  'settings/person/person-a/target',
  'settings/person/person-a/shares',
  'settings/person/person-a/extras',
  'settings/person/person-b/rules',
  'settings/person/person-a/usual',
  'settings/person/person-a/hidden',
  'settings/household/pots',
  'settings/household/shopping',
  'settings/household/freezer',
  'settings/household/times',
  'settings/account/password',
  'settings/account/sign-out',
  'settings/account/delete',
];

for (const phone of PHONES) {
  test(`the settings fit ${phone.name}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: phone.colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize(phone);
    for (const route of SETTINGS) {
      await open(page, route, { text: phone.text, lang: phone.lang });
      await shot(page, `set-${phone.name}-${route.replaceAll('/', '_')}`);
      expect.soft(await faults(page), route).toEqual([]);
    }
  });
}

/** Tab until the focus is on this control. */
async function tabTo(page: Page, name: RegExp) {
  for (let i = 0; i < 40; i++) {
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLInputElement | null;
      return (el?.getAttribute('aria-label') ?? el?.labels?.[0]?.textContent ?? el?.textContent ?? '').trim();
    });
    if (name.test(at.replace(/[\u2066-\u2069]/g, ''))) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`not reached with Tab: ${name}`);
}

test('the first start works with the keyboard alone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, 'start', { scenario: 'firstStart' });
  const heading = page.getByRole('heading', { level: 1 });
  await tabTo(page, /^Name for signing in/);
  await page.keyboard.type('robin');
  await tabTo(page, /^Password/);
  await page.keyboard.type(['any', 'word'].join('-'));
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText('I am…');
  await tabTo(page, /^Robin$/);
  await page.keyboard.press('Space');
  await tabTo(page, /^I am Robin/);
  await page.keyboard.press('Enter');
  await expect(heading).toContainText('how much do you eat');
  await expect(heading).toBeFocused();
  await tabTo(page, /^Calories a day/);
  await page.keyboard.type('2300');
  await page.keyboard.press('Enter');
  await expect(heading).toContainText('Kim');
  await expect(heading).toBeFocused();
  await tabTo(page, /^Calories a day/);
  await page.keyboard.type('1900');
  await page.keyboard.press('Enter');
  await expect(heading).toContainText('What must');
  await tabTo(page, /^Alcohol/);
  await page.keyboard.press('Space');
  const sheet = page.getByRole('dialog', { name: 'Avoid vinegar too?' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('checkbox', { name: /^Alcohol/ })).toBeChecked();
  await tabTo(page, /^Next$/);
  await page.keyboard.press('Enter');
  await expect(heading).toContainText('Kim');
});

for (const phone of PHONES) {
  test(`sheets and rarer states fit ${phone.name}`, async ({ page }) => {
    const de = phone.lang === 'de';
    const say = (en: string, german: string) => (de ? german : en);
    const button = (en: string, german: string) =>
      page.getByRole('button', { name: say(en, german), exact: true });
    await page.emulateMedia({ colorScheme: phone.colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize(phone);
    const look = async (name: string) => {
      await shot(page, `more-${phone.name}-${name}`);
      expect.soft(await faults(page), name).toEqual([]);
    };
    const at = (route: string, scenario = 'week') =>
      open(page, route, { scenario, text: phone.text, lang: phone.lang });

    await at('settings/person/person-b/rules');
    await click(page.getByRole('checkbox', { name: say('Alcohol', 'Alkohol') }));
    await expect(page.getByRole('dialog')).toBeVisible();
    await look('vinegar');

    await at('settings/person/person-a/usual');
    await click(page.getByRole('button', { name: say('Breakfast', 'Frühstück') }));
    await page.getByRole('dialog').getByLabel(say('Every day', 'Jeden Tag')).selectOption({ index: 1 });
    await look('usual');

    await at('settings/household/pots');
    await click(button('Add a pot', 'Topf hinzufügen'));
    await click(button('Save', 'Speichern'));
    await look('pot');

    await at('settings/person/person-a/target');
    await page.getByLabel(say('Calories a day', 'Kalorien am Tag')).fill('1100');
    await click(button('Save', 'Speichern'));
    await look('low');
    await click(page.getByRole('button', { name: say('Yes, plan with', 'Ja, mit') }));
    await expect(
      page.getByRole('button', { name: say('Update this week?', 'Diese Woche anpassen?') }),
    ).toBeVisible();
    await look('saved');

    await at('settings/person/person-a/rules');
    await click(page.getByRole('checkbox', { name: 'Gluten' }));
    await click(page.getByRole('button', { name: say('Update this week?', 'Diese Woche anpassen?') }));
    await expect(page.getByRole('dialog').getByText('Gluten').first()).toBeVisible();
    await look('affected');
    await click(page.getByRole('dialog').getByRole('link', { name: say('To the week', 'Zur Woche') }));
    await expect(
      page.getByRole('heading', {
        name: say('These dishes no longer fit', 'Diese Gerichte passen nicht mehr'),
      }),
    ).toBeVisible();
    await look('affected-week');
    await click(
      page
        .locator('main')
        .getByRole('link', { name: say('Dinner', 'Abendessen') })
        .first(),
    );
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(say('Swap', 'Tauschen'));

    await at('settings/account/sign-out', 'offline');
    await click(button('Sign out', 'Abmelden'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      say('Really sign out?', 'Wirklich abmelden?'),
    );
    await look('sign-out');

    await at('settings/account/delete');
    await click(button('Go on to deleting', 'Weiter zum Löschen'));
    await click(button('Delete all data now', 'Jetzt alle Daten löschen'));
    await look('delete');

    await at('start', 'newHousehold');
    await page.getByLabel(say('Name for signing in', 'Name zum Anmelden')).fill('robin');
    await page.getByLabel(say('Password', 'Passwort'), { exact: true }).fill(['any', 'word'].join('-'));
    await click(button('Sign in', 'Anmelden'));
    await click(button('Next', 'Weiter'));
    await look('names');

    await at('start', 'signInAgain');
    await look('again');
  });
}

test('a double tap on "Next" does not save an unusually low target', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, 'start', { scenario: 'firstStart' });
  await page.getByLabel('Name for signing in').fill('robin');
  await page.getByLabel('Password', { exact: true }).fill(['any', 'word'].join('-'));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('Robin', { exact: true }).click();
  await page.getByRole('button', { name: /^I am .*Robin/ }).click();
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toContainText('how much do you eat');
  await page.getByLabel('Calories a day').fill('230');
  const next = (await page.getByRole('button', { name: 'Next' }).boundingBox())!;
  for (const pause of [120, 700, 0]) {
    await page.mouse.click(next.x + next.width / 2, next.y + next.height / 2);
    await page.waitForTimeout(pause);
  }
  await expect(heading).toContainText('Robin');
  const yes = page.getByRole('button', { name: /^Yes, plan with/ });
  await expect(yes).toBeInViewport();
  await page.waitForTimeout(600);
  await yes.click();
  await expect(heading).toContainText('Kim');
});

test('no tab leads to building a week before the questions are answered', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, 'start', { scenario: 'firstStart' });
  await page.getByLabel('Name for signing in').fill('robin');
  await page.getByLabel('Password', { exact: true }).fill(['any', 'word'].join('-'));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('Robin', { exact: true }).click();
  await page.getByRole('button', { name: /^I am .*Robin/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('how much do you eat');
  await page.getByRole('link', { name: 'Week' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Week');
  await expect(page.getByRole('button', { name: /^Build/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Answer now' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('how much do you eat');
});

for (const [lang, again, slow, cut] of [
  ['en', 'Try again', /taking long to answer/, /^No internet\./],
  ['de', 'Nochmal versuchen', /braucht lange/, /^Kein Internet\./],
] as const) {
  test(`a long first load is explained, ${lang}, 320 px and 200 %`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.clock.install();
    await open(page, 'start', { scenario: 'arriving', text: 200, lang });
    await expect(page.getByRole('button', { name: again })).toHaveCount(0);
    await page.clock.fastForward('00:11');
    await expect(page.getByText(slow)).toBeVisible();
    await shot(page, `first-load-slow-${lang}`);
    expect(await faults(page)).toEqual([]);
    const button = page.getByRole('button', { name: again });
    // Where it lies on the page, however far the tap has scrolled.
    const place = () =>
      button.evaluate((b: HTMLElement) => [b.offsetLeft, b.offsetTop, b.offsetWidth, b.offsetHeight]);
    const before = await place();
    await button.click();
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByText(slow)).toBeVisible();
    expect(await place()).toEqual(before);
    await shot(page, `first-load-trying-${lang}`);
    // No connection is said differently, with the same button.
    await page.context().setOffline(true);
    await page.evaluate(() => {
      const { fakePort } = window as unknown as { fakePort: { set(patch: object): void } };
      fakePort.set({ sync: { lastSync: null, server: 'offline' } });
    });
    await expect(page.getByText(cut)).toBeVisible();
    await expect(page.getByRole('button', { name: again })).toBeVisible();
    await shot(page, `first-load-offline-${lang}`);
    expect(await faults(page)).toEqual([]);
  });
}
