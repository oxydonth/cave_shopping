// privacy: sample-data. Robin and Kim and all their numbers are invented.
// The first start and the settings on small phones, with the invented Robin and Kim.
// `SHOTS=<folder>` also writes screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

type Lang = 'en' | 'de';

async function open(page: Page, route: string, o: { text?: number; scenario?: string; lang?: Lang } = {}) {
  if (o.lang) await page.addInitScript((lang) => localStorage.setItem('cave_shopping:lang', lang), o.lang);
  await page.goto(`/?today=2027-01-06&scenario=${o.scenario ?? 'week'}#/${route}`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), o.text ?? 100);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The window as it is, and with `-full` the whole page: the shell scrolls inside <main>. */
async function shot(page: Page, name: string) {
  const folder = process.env['SHOTS'];
  if (!folder) return;
  await page.screenshot({ path: `${folder}/${name}.png` });
  const more = await page.locator('main').evaluate((el) => el.scrollHeight - el.clientHeight);
  if (more <= 0) return;
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: size.height + more });
  await page.screenshot({ path: `${folder}/${name}-full.png` });
  await page.setViewportSize(size);
}

/** What is wrong with sizes and with axe, as readable lines. */
async function faults(page: Page): Promise<string[]> {
  const sizes = await page.evaluate(() => {
    const wrong: string[] = [];
    const main = document.querySelector('main')!;
    if (main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > innerWidth) {
      wrong.push('sideways scrolling');
    }
    const scope = document.querySelector('dialog[open]') ?? document;
    const targets = scope.querySelectorAll<HTMLElement>(
      'button, a[href], select, input:not([type=radio], [type=checkbox]), label:has(input)',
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
    return wrong;
  });
  await page.evaluate(axe);
  const access = await page.evaluate(async () => {
    interface Violation {
      id: string;
      nodes: { target: string[] }[];
    }
    const run = (window as unknown as { axe: { run(): Promise<{ violations: Violation[] }> } }).axe;
    const { violations } = await run.run();
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
  return [...sizes, ...access];
}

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
  await look('1-sign-in');
  await page.getByLabel(w.name).fill('robin');
  await page.getByLabel(w.password, { exact: true }).fill(['any', 'word'].join('-'));
  await button(w.signIn).click();
  await page.getByText('Robin', { exact: true }).click();
  await look('2-i-am');
  await button(w.iAm).click();
  await page.getByLabel(w.kcal).fill('2300');
  await look('3-target');
  await button(w.next).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Kim');
  await page.getByLabel(w.kcal).fill('1900');
  await button(w.next).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Robin');
  await page.getByRole('checkbox', { name: w.nuts }).check();
  await look('4-rules');
  await button(w.next).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Kim');
  await page.getByRole('checkbox', { name: w.none }).check();
  await button(w.next).click();
  await look('5-foods');
  await button(w.next).click();
  await look('6-pots');
  await button(w.later).click();
  await page.getByLabel(w.region).selectOption('BY');
  await look('7-shopping');
  await button(w.next).click();
  await look('8-freezer');
  await button(w.next).click();
  await look('9-home');
  await button(w.later).click();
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
    await page.getByRole('checkbox', { name: say('Alcohol', 'Alkohol') }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await look('vinegar');

    await at('settings/person/person-a/usual');
    await page.getByRole('button', { name: say('Breakfast', 'Frühstück') }).click();
    await page.getByRole('dialog').getByLabel(say('Every day', 'Jeden Tag')).selectOption({ index: 1 });
    await look('usual');

    await at('settings/household/pots');
    await button('Add a pot', 'Topf hinzufügen').click();
    await button('Save', 'Speichern').click();
    await look('pot');

    await at('settings/person/person-a/target');
    await page.getByLabel(say('Calories a day', 'Kalorien am Tag')).fill('1100');
    await button('Save', 'Speichern').click();
    await look('low');
    await button('Save', 'Speichern').click();
    await expect(
      page.getByRole('button', { name: say('Update this week?', 'Diese Woche anpassen?') }),
    ).toBeVisible();
    await look('saved');

    await at('settings/account/delete');
    await button('Go on to deleting', 'Weiter zum Löschen').click();
    await button('Delete all data now', 'Jetzt alle Daten löschen').click();
    await look('delete');

    await at('start', 'newHousehold');
    await page.getByLabel(say('Name for signing in', 'Name zum Anmelden')).fill('robin');
    await page.getByLabel(say('Password', 'Passwort'), { exact: true }).fill(['any', 'word'].join('-'));
    await button('Sign in', 'Anmelden').click();
    await button('Next', 'Weiter').click();
    await look('names');

    await at('start', 'signInAgain');
    await look('again');
  });
}
