// privacy: sample-data. Robin and Kim and all their numbers are invented.
// A rehearsal: the release build and the real server over the built-in database, two
// browser contexts as two phones, through the screens. `npm run build`, then
// `node tools/rehearsal.ts`. `OUT=<folder>` takes screenshots and what each page says.
// Everything stays on 127.0.0.1; passwords and the key are made up here at each run.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { createAccounts } from '../server/accounts/accounts.ts';
import { appServer } from '../server/app/server.ts';
import { createService } from '../server/app/service.ts';
import type { Database } from '../server/app/database.ts';
import { databaseFor } from '../server/tests/app-database.ts';
import { freshDatabase } from '../server/tests/harness.ts';
import { createStaticHandler, listFiles, readRules } from './build/static.ts';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = process.env.OUT ?? mkdtempSync(path.join(tmpdir(), 'rehearsal-'));
mkdirSync(out, { recursive: true });

// The server -------------------------------------------------------------------

// Time: the server's clock, and with it the database's, is moved together with the phones'.
// It starts on a Friday morning whatever the day is: the steps name days of that week.
const Real = Date;
let ahead = Real.parse('2027-01-01T10:00:00+01:00') - Real.now();
// Playwright keeps to the real time: a page that opens replays what Playwright told its clock,
// and counts on from how long ago that was. With the made-up time it would be at today again.
const time = (): number => {
  const caller = new Error().stack!.split('\n')[3] ?? '';
  return Real.now() + (caller.includes('node_modules/playwright') ? 0 : ahead);
};
globalThis.Date = class extends Real {
  constructor(...args: unknown[]) {
    super(...((args.length ? args : [time()]) as [number]));
  }
  static override now(): number {
    return time();
  }
} as DateConstructor;

const db = await freshDatabase();
const key = randomBytes(32);
const rules = readRules(path.join(root, 'tools/build/headers.json'));
let port = 0;
let stop = async () => {};
const log: string[] = [];

let database: Database;

async function start(): Promise<void> {
  database = await databaseFor(db, 'caveshop_app');
  const service = createService({
    database,
    get origin() {
      return `http://127.0.0.1:${port}`;
    },
    key,
    status: () => ({ full: false, notices: [] }),
    log: (line) => log.push(line),
    unsafe: () => {
      throw new Error('unsafe database');
    },
    headers: rules,
    files: createStaticHandler({
      files: listFiles(path.join(root, 'dist')),
      rules,
      config: { format: 1, release: 'rehearsal' },
    }),
  });
  const server = appServer(service.handle);
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
  stop = async () => {
    await service.close();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await database.close();
  };
}

await start();
const owner = await databaseFor(db, 'caveshop_owner');
const [first, second] = await createAccounts(owner, ['robin', 'kim']);

// The phones -------------------------------------------------------------------

const browser = await chromium.launch();

interface Phone {
  name: string;
  password: string;
  context: BrowserContext;
  page: Page;
  /** Requests to the server's `/api`, to see a storm. */
  asked: number;
}

/** Problems seen on any phone, with the step they came up in. */
const problems: string[] = [];
let step = 'start';
let traffic = 0;

async function phone(name: string, password: string, width: number, lang = 'en-GB'): Promise<Phone> {
  const context = await browser.newContext({
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width, height: 700 },
    locale: lang,
    timezoneId: 'Europe/Berlin',
    hasTouch: true,
    // As Tailscale names the phone's network account.
    extraHTTPHeaders: { 'tailscale-user-login': `${name}@rehearsal.invalid` },
  });
  await context.clock.install({ time: Date.now() });
  // Without a network card the browser says "offline" all the time: the script says it.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', {
      get: () => localStorage.getItem('rehearsal:offline') === null,
    });
  });
  const page = await context.newPage();
  const made: Phone = { name, password, context, page, asked: 0 };
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) made.asked += 1;
  });
  // A signed-out phone asks whether the server is there, and is told that it is not known.
  const expected = (status: number, url: string) => status === 401 && url.endsWith('/api/me');
  page.on('console', (m) => {
    // Being unreachable is part of the rehearsal; the browser notes each try.
    if (/ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED/.test(m.text())) return;
    if (m.text().includes('401') && expected(401, m.location().url)) return;
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${step} ${name}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`${step} ${name}: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400 && !expected(r.status(), r.url()))
      problems.push(`${step} ${name}: ${r.status()} ${new URL(r.url()).pathname}`);
    void r.body().then(
      (body) => (traffic += body.length),
      () => {},
    );
  });
  return made;
}

// What is done and seen ----------------------------------------------------------

const times: [ms: number, what: string][] = [];

/** As somebody who has read what is new on the page: the app swallows a tap that comes sooner. */
async function tap(target: Locator, then?: Locator): Promise<void> {
  const label = String(target).slice(0, 80);
  // A person taps what has been in sight for a moment. What the bar at the bottom covers is in
  // sight only when it has gone, and the list loses a tap where the bar stood just now.
  await target.click({ trial: true, timeout: 10_000 });
  await target.page().waitForTimeout(600);
  await target.click({ timeout: 10_000 });
  const from = performance.now();
  if (then) {
    await then.first().waitFor({ timeout: 30_000 });
    took(from, `after ${label}`);
  }
}

/** How long something that was waited for took, since `from`. */
function took(from: number, what: string): void {
  times.push([Math.round(performance.now() - from), `${step}: ${what}`]);
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });

/** The passwords made up for this run are written into no file and no log. */
const unsaid = (text: string): string =>
  phones.reduce((left, p) => left.replaceAll(p.password, '(password)'), text);

let shots = 0;
/** A screenshot and the page's words and controls, for reading afterwards. */
async function look(p: Phone, name: string): Promise<void> {
  const file = path.join(out, `${String(++shots).padStart(3, '0')}-${p.name}-${name.replaceAll(' ', '-')}`);
  await p.page.waitForTimeout(400);
  // A sheet lies over the window only: the whole page would show it half-way down.
  const sheet = await p.page.locator('dialog[open]').count();
  await p.page.screenshot({ path: `${file}.png`, fullPage: sheet === 0 });
  const said = await p.page.locator('body').ariaSnapshot();
  writeFileSync(`${file}.txt`, unsaid(`${p.page.url()}\n${said}\n`));
}

/** What a page says, without what passes: the bar that offers "Undo". */
async function words(page: Page): Promise<string> {
  let text = await page.locator('main').innerText();
  for (const passing of await page.locator('main [role=status]').allInnerTexts()) {
    if (passing) text = text.replace(passing, '');
  }
  return text.replace(/[\u2066-\u2069]/g, '').replace(/\n{2,}/g, '\n');
}

/** Both phones open this page and say the same; how long that took. */
/** A week page left on "Next week" stays there, also once that week has begun. */
async function thisWeek(p: Phone): Promise<void> {
  const now = p.page.getByRole('radio', { name: 'This week' });
  await now.waitFor();
  if (!(await now.isChecked())) {
    console.log(`  ${p.name}: the week page was still on "Next week"`);
    await tap(p.page.getByText('This week', { exact: true }));
  }
  const today = p.page.getByRole('button', { name: /^Today,/ });
  if ((await today.isVisible()) && (await today.getAttribute('aria-expanded')) === 'false') {
    console.log(`  ${p.name}: today was folded on the week page`);
    await tap(today);
  }
}

async function same(a: Phone, b: Phone, route: string): Promise<string> {
  for (const p of [a, b]) {
    // Opened anew: what was ticked before stands in the trolley on both alike.
    if (route === 'list') await p.page.goto('/#/more');
    await p.page.goto(`/#/${route}`);
  }
  if (route === 'week') for (const p of [a, b]) await thisWeek(p);
  // Also what comes after the first look waits behind "Show": a late tick is no difference.
  const showChanges = async () => {
    for (const p of [a, b]) {
      const show = button(p.page, /changes? · Show$/);
      if (!(await show.isVisible())) continue;
      console.log(`  ${p.name}: ${route} had "${await show.innerText()}"`);
      // It goes by itself if what waited is taken back meanwhile.
      await tap(show).catch(async (error: unknown) => {
        if (await show.isVisible()) throw error;
      });
    }
  };
  const from = Date.now();
  // Each phone names its own person first, and "You" is that person: so lines, not their order.
  const read = async (p: Phone) => {
    const text = await words(p.page);
    const both = route === 'settings' ? text.replace(/People[\s\S]*?Household/, '') : text;
    return both.split('\n').filter(Boolean).sort().join('\n');
  };
  let texts = ['', ''];
  let told = false;
  let again = false;
  while (Date.now() - from < 20_000) {
    await a.page.waitForTimeout(250);
    await showChanges();
    texts = [await read(a), await read(b)];
    if (texts[0] === texts[1] && texts[0] !== '') break;
    // What had not arrived at the first look.
    if (!told && Date.now() - from > 1500) {
      told = true;
      const [x, y] = texts.map((t) => t.split('\n'));
      const more = (here: string[], there: string[]) => {
        const left = [...there];
        return here.filter((line) => {
          const at = left.indexOf(line);
          if (at >= 0) left.splice(at, 1);
          return at < 0;
        });
      };
      console.log(`  ${route} differs: ${JSON.stringify([more(x!, y!), more(y!, x!)]).slice(0, 300)}`);
    }
    // A tick of the other phone that arrived late stays in its place until the list is opened anew.
    if (route === 'list' && !again && Date.now() - from > 4000) {
      again = true;
      for (const p of [a, b]) {
        await p.page.goto('/#/more');
        await p.page.goto(`/#/${route}`);
      }
    }
  }
  const took = Date.now() - from;
  const equal = texts[0] === texts[1];
  console.log(`  same ${route}: ${equal ? `yes after ${took} ms` : 'NO'}`);
  writeFileSync(path.join(out, `same-${step}-${route.replaceAll('/', '_')}.txt`), texts.join('\n=====\n'));
  if (!equal) problems.push(`${step}: the phones differ at ${route}`);
  await look(a, `${step}-${route.replaceAll('/', '_')}`);
  await look(b, `${step}-${route.replaceAll('/', '_')}`);
  return texts[0]!;
}

async function run(name: string, fn: () => Promise<void>): Promise<void> {
  step = name;
  const from = Date.now();
  let why: string;
  try {
    await fn();
    console.log(`ok ${name} (${Date.now() - from} ms)`);
    return;
  } catch (error) {
    why = unsaid((error as Error).message);
  }
  console.log(`FAILED ${name}: ${why.split('\n').slice(0, 12).join('\n')}`);
  for (const p of phones) await look(p, `failed-${name}`).catch(() => {});
  problems.push(`${name}: failed`);
  // Not the error itself, whose log of the calls may hold a password.
  throw new Error(`The rehearsal stopped at "${name}"`);
}

const robin = await phone('robin', first!.password, 320);
const kim = await phone('kim', second!.password, 390);
const phones = [robin, kim];

// The steps --------------------------------------------------------------------

async function signIn(p: Phone): Promise<void> {
  const { page } = p;
  await page.getByLabel('Name for signing in').fill(p.name);
  await page.getByLabel('Password', { exact: true }).fill(p.password);
  await tap(
    button(page, 'Sign in'),
    heading(page).filter({ hasNotText: 'Welcome' }).or(button(page, 'Yes, this is my phone')),
  );
  if (await button(page, 'Yes, this is my phone').isVisible()) {
    await look(p, 'is-this-your-phone');
    await tap(button(page, 'Yes, this is my phone'), heading(page).filter({ hasNotText: /Welcome|moment/ }));
  }
}

async function firstStart(): Promise<void> {
  const { page } = robin;
  const next = () => button(page, 'Next');
  const opened = performance.now();
  await page.goto('/');
  await heading(page).waitFor();
  took(opened, 'the first page on a phone that never had the app');
  await look(robin, 'first-load');
  console.log(`  first load: ${(traffic / 1024).toFixed(0)} kB`);
  await signIn(robin);
  await look(robin, 'people');
  await page.getByLabel('First person').fill('Robin');
  await page.getByLabel('Second person').fill('Kim');
  await tap(next(), page.getByRole('heading', { name: 'I am…' }));
  await tap(page.getByText('Robin', { exact: true }));
  await tap(button(page, /^I am .*Robin/), page.getByRole('heading', { name: /how much do you eat/ }));
  await page.getByLabel('Calories a day').fill('2300');
  await look(robin, 'target');
  await tap(next(), heading(page).filter({ hasText: 'Kim' }));
  await page.getByLabel('Calories a day').fill('1900');
  await tap(next(), heading(page).filter({ hasText: 'Robin' }));
  await tap(page.getByRole('checkbox', { name: /^Nuts/ }));
  await look(robin, 'rules');
  await tap(next(), heading(page).filter({ hasText: 'Kim' }));
  await tap(page.getByRole('checkbox', { name: 'None of these' }));
  await tap(next(), heading(page).filter({ hasText: 'like' }));
  await look(robin, 'foods');
  await tap(next(), page.getByRole('heading', { name: 'Your pots' }));
  await look(robin, 'pots');
  await tap(button(page, 'Later'), heading(page).filter({ hasText: 'shop' }));
  await page.getByLabel('Public holidays of').selectOption('BY');
  await look(robin, 'shopping');
  await tap(next(), heading(page).filter({ hasText: 'freezer' }));
  await look(robin, 'freezer');
  await tap(next(), heading(page).filter({ hasText: 'at home' }));
  await look(robin, 'home');
  await tap(button(page, 'Later'), page.getByRole('link', { name: 'To the first week' }));
  await look(robin, 'ready');
}

async function join(): Promise<void> {
  const { page } = kim;
  await page.goto('/');
  await heading(page).waitFor();
  await signIn(kim);
  await look(kim, 'join-who');
  await tap(page.getByText('Kim', { exact: true }));
  await tap(button(page, /^I am .*Kim/), heading(page).filter({ hasNotText: 'I am' }));
  await look(kim, 'joined');
}

async function planWeek(): Promise<void> {
  const { page } = robin;
  await page.goto('/#/week');
  await tap(button(page, 'Build a week'), button(page, 'Use this week').or(button(page, 'Build')));
  await look(robin, 'build-sheet');
  if (await button(page, 'Build').isVisible())
    await tap(button(page, 'Build'), button(page, 'Use this week'));
  await look(robin, 'preview');
  await tap(button(page, 'Use this week'), page.getByText('The new week is saved.'));
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
}

/** The week that starts tomorrow. */
async function planNext(): Promise<void> {
  const { page } = robin;
  await page.goto('/#/week');
  await tap(button(page, 'Plan next week'), button(page, 'Build a week'));
  await look(robin, 'next-week-form');
  await tap(button(page, 'Build a week'), button(page, 'Use this week').or(button(page, 'Build')));
  await look(robin, 'next-week-sheet');
  if (await button(page, 'Build').isVisible())
    await tap(button(page, 'Build'), button(page, 'Use this week'));
  await look(robin, 'next-week-preview');
  await tap(button(page, 'Use this week'), page.getByText('The new week is saved.'));
  await same(robin, kim, 'list');
  await numbers();
}

/** Hours pass, for the server and for both phones. */
async function later(hours: number): Promise<void> {
  ahead += hours * 3_600_000;
  for (const p of phones) {
    await p.context.clock.fastForward(hours * 3_600_000);
    await p.context.clock.setSystemTime(Date.now());
  }
}

/** Opens the page again. The phone's made-up clock has to be told the time before it does. */
async function reopen(p: Phone): Promise<void> {
  await p.context.clock.setSystemTime(Date.now());
  await p.page.reload();
}

const boxes = (page: Page) => page.getByRole('checkbox');
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The things on the list, by the words before their amount. */
async function things(page: Page): Promise<string[]> {
  await boxes(page).first().waitFor();
  const names = await boxes(page).evaluateAll((all) =>
    all.map((b) => (b as HTMLInputElement).labels![0]!.textContent!),
  );
  return names.map((n) => n.split(/\d/)[0]!);
}

/** "3 changes · Show": noted, with what it then changes, and taken. */
async function waiting(p: Phone, when: string): Promise<void> {
  const show = button(p.page, /changes? · Show$/);
  if (!(await show.isVisible())) return;
  const said = await show.innerText();
  const before = (await words(p.page)).split('\n');
  await tap(show);
  await p.page.waitForTimeout(600);
  const after = (await words(p.page)).split('\n');
  const fresh = after.filter((line) => !before.includes(line));
  const gone = before.filter((line) => !after.includes(line));
  problems.push(
    `${step} ${p.name}, ${when}: "${said}"; after it new ${JSON.stringify(fresh.slice(0, 6))}, gone ${JSON.stringify(gone.slice(0, 6))}`,
  );
}

/** A tap on a box. One that does nothing is noted, and a second follows, as a person's would. */
async function tick(p: Phone, box: Locator, what: string): Promise<void> {
  const was = await box.isChecked();
  await tap(box);
  await p.page.waitForTimeout(200);
  if ((await box.isChecked()) !== was) return;
  problems.push(`${step} ${p.name}: the tap on ${what} did nothing`);
  await look(p, 'lost-tick');
  await tap(box);
}

/** The first box from the nth on that is not ticked: a tap on a ticked one would take it back. */
async function unticked(page: Page, n: number): Promise<Locator> {
  await boxes(page).first().waitFor();
  const at = await boxes(page).evaluateAll(
    (all, n) => all.findIndex((b, i) => i >= n && !(b as HTMLInputElement).checked),
    n,
  );
  return boxes(page).nth(at);
}

async function shop(): Promise<void> {
  for (const p of phones) await p.page.goto('/#/list');
  for (const p of phones) await p.page.waitForTimeout(1500);
  for (const p of phones) await waiting(p, 'opening the list');
  const all = await things(robin.page);
  console.log(`  on the list: ${all.length}`);
  // What was ticked in the steps before is in the trolley already.
  const had = (await button(robin.page, /^Done shopping/).count()) ? await ticked(robin) : 0;
  const ticks = async (p: Phone, names: string[]) => {
    for (const name of names) {
      const box = p.page.getByRole('checkbox', { name: new RegExp(`^${escape(name)}`) });
      // The other phone may have been here already: then it is in the trolley.
      if (await box.first().isChecked()) {
        problems.push(`${step} ${p.name}: ${name} was already ticked`);
        continue;
      }
      await tick(p, box.first(), name);
    }
  };
  await Promise.all([
    ticks(
      robin,
      all.filter((_, i) => i % 2 === 0),
    ),
    ticks(
      kim,
      all.filter((_, i) => i % 2 === 1),
    ),
  ]);
  const done = (p: Phone) => button(p.page, new RegExp(`^Done shopping \\(${had + all.length}\\)`));
  const from = performance.now();
  for (const p of phones) await done(p).waitFor();
  console.log(
    `  both have all ${had + all.length} in the trolley after ${Math.round(performance.now() - from)} ms`,
  );
  for (const p of phones) await waiting(p, 'after ticking');
  await same(robin, kim, 'list');
  await tap(done(robin));
  await look(robin, 'done-shopping');
  const which = robin.page.getByRole('dialog');
  if (await which.isVisible()) await tap(which.getByRole('button').first());
  await look(robin, 'put-away');
  await same(robin, kim, 'list');
  await same(robin, kim, 'stock');
}

/** As the server keeps it, asked between two requests of the phones. */
const kept = <R>(sql: string) =>
  database.transaction(async (query) => {
    await db.exec('set session authorization postgres');
    return query<R>(sql);
  });

/** What the server has of cooking and stock; a lot below nothing is a problem. */
async function numbers(): Promise<{ cooked: number; lots: number; grams: number; list: number }> {
  // One step counts once per lot, also where both phones took it. What a split took from a
  // lot lies in the lot it made.
  // A counted lot holds what was counted, and what came after that; the app never shows less
  // than nothing of it, also where one phone counted and the other threw away.
  const once = `with once as (select distinct on (lot_id, kind, ref) lot_id, kind, ref, to_lot, grams,
        substr(coalesce(stamps->>'amount', stamps->>'life'), 3) collate "C" as at
      from stock_moves where not deleted order by lot_id, kind, ref, op),
    counted as (select lot_id, max(at) as at from once where kind = 'count' group by lot_id),
    moves as (select o.lot_id, case when o.kind in ('add', 'count') then o.grams else -o.grams end as g
        from once o left join counted c on c.lot_id = o.lot_id
        where c.at is null or o.at > c.at or (o.kind = 'count' and o.at = c.at)
      union all select o.to_lot, o.grams from once o left join counted c on c.lot_id = o.to_lot
        where o.kind = 'split' and o.to_lot is not null and (c.at is null or o.at > c.at)),
    per as (select lot_id, case when lot_id in (select lot_id from counted)
        then greatest(sum(g), 0) else sum(g) end as g from moves group by lot_id),
    under as (select lot_id from per where g < -0.5)`;
  const [found] = await kept<{ cooked: number; lots: number; grams: number; list: number; below: number }>(
    `${once} select
       (select count(*)::int from cook_logs where not deleted) as cooked,
       (select count(*)::int from stock_lots where not deleted) as lots,
       (select coalesce(round(sum(g)), 0)::int from per) as grams,
       (select count(*)::int from list_items where not deleted and finished is null and not dropped) as list,
       (select count(*)::int from under) as below`,
  );
  const { below, ...rest } = found!;
  console.log(`  server: ${JSON.stringify(rest)}`);
  if (below) {
    const under = await kept(
      `${once} select l.ingredient_id, o.kind, left(o.ref, 30) as ref, o.grams::float
         from once o join stock_lots l on l.id = o.lot_id where o.lot_id in (select lot_id from under)`,
    );
    problems.push(`${step}: ${below} lots below nothing: ${JSON.stringify(under).slice(0, 600)}`);
  }
  return rest;
}

/** The sheet of the meal of this kind on the week page: today's, or of a day to open first. */
async function meal(p: Phone, slot: string, day?: string): Promise<Locator> {
  await p.page.goto('/#/week');
  if (day) {
    await thisWeek(p);
    const title = p.page.getByRole('button', { name: new RegExp(day) });
    await title.waitFor();
    if ((await title.getAttribute('aria-expanded')) === 'false') await tap(title);
  }
  const meals = p.page.getByRole('button', { name: new RegExp(`^${slot} `) });
  await tap(
    day
      ? p.page
          .getByRole('region', { name: new RegExp(day) })
          .getByRole('button', { name: new RegExp(`^${slot} `) })
      : meals.first(),
  );
  const sheet = p.page.getByRole('dialog');
  await sheet.waitFor();
  return sheet;
}

async function eatOut(): Promise<void> {
  const { page } = robin;
  await page.goto('/#/week');
  await tap(page.getByRole('button', { name: 'Eat out' }).first());
  await tap(page.getByRole('button', { name: /Lunch.*Both.*eat out/ }));
  await look(robin, 'ate-out');
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
  await numbers();
}

async function cook(): Promise<void> {
  const { page } = robin;
  await page.goto('/#/week');
  await look(robin, 'saturday-after');
  const sheet = await meal(robin, 'Dinner');
  await tap(sheet.getByRole('link', { name: 'Recipe' }), heading(page).filter({ hasNotText: 'Week' }));
  await look(robin, 'recipe');
  await tap(page.getByRole('link', { name: 'Start cooking' }), button(page, 'Mark as cooked'));
  await look(robin, 'cooking');
  await tap(page.getByRole('button', { name: /^Step 1 / }));
  await tap(page.getByRole('link', { name: 'Weigh' }), page.getByRole('heading', { name: 'Weigh the pots' }));
  await look(robin, 'before-cooked');
  await tap(button(page, 'Mark as cooked'), page.getByText(/[Mm]arked as cooked|Cooked on/));
  await look(robin, 'cooked');
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
  await numbers();
}

async function close(p: Phone): Promise<void> {
  if (await p.page.getByRole('dialog').isVisible()) await p.page.keyboard.press('Escape');
}

async function freeze(): Promise<void> {
  const { page } = robin;
  await page.goto('/#/week');
  await look(robin, 'sunday');
  const frozen = page.getByRole('button', { name: /^Frozen/ });
  if (!(await frozen.first().isVisible())) {
    problems.push(`${step}: nothing to freeze is offered on the week page today`);
    return;
  }
  await tap(frozen.first());
  await look(robin, 'frozen');
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
  await numbers();
}

/** No network for this phone, and back. */
async function offline(p: Phone, off: boolean): Promise<void> {
  await p.page.evaluate((off) => {
    if (off) localStorage.setItem('rehearsal:offline', '1');
    else localStorage.removeItem('rehearsal:offline');
  }, off);
  await p.context.setOffline(off);
  await p.page.evaluate((off) => void window.dispatchEvent(new Event(off ? 'offline' : 'online')), off);
}

/** Today's dinner, marked as cooked from its sheet. */
async function cookDinner(p: Phone): Promise<void> {
  const sheet = await meal(p, 'Dinner');
  const mark = sheet.getByRole('button', { name: 'Mark as cooked' });
  if (await mark.isVisible()) {
    await tap(mark);
    await mark.waitFor({ state: 'hidden' });
  } else problems.push(`${step} ${p.name}: today's dinner cannot be marked as cooked`);
  await look(p, 'cooked-dinner');
  await close(p);
}

async function tickFirst(p: Phone, n: number): Promise<void> {
  await p.page.goto('/#/list');
  const box = boxes(p.page).nth(n);
  await box.waitFor();
  await tick(p, box, `row ${n + 1}`);
}

async function twoDaysAway(): Promise<void> {
  await same(robin, kim, 'week');
  const before = await numbers();
  await offline(kim, true);
  await cookDinner(robin);
  await cookDinner(kim);
  await tickFirst(robin, 0);
  await tickFirst(kim, 1);
  await look(kim, 'offline-list');
  await later(48);
  await robin.page.goto('/#/week');
  await tap(robin.page.getByRole('button', { name: 'Eat out' }).first());
  await tap(robin.page.getByRole('button', { name: /Dinner.*Both.*eat out/ }));
  // The app opens again without a network.
  const from = performance.now();
  await reopen(kim);
  await heading(kim.page).waitFor();
  took(from, 'the app opened again without a network');
  await kim.page.goto('/#/week');
  await look(kim, 'two-days-offline');
  await offline(kim, false);
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
  const after = await numbers();
  const uses = await kept<{ ref: string; op: string; lots: number; grams: number }>(
    `select ref, op, count(*)::int as lots, round(sum(grams))::int as grams from stock_moves
       where kind = 'use' and grams > 0 group by ref, op order by 1, 2`,
  );
  console.log(`  taken from stock: ${JSON.stringify(uses)}`);
  // Each phone keeps its record of the cooking; the food must be taken once.
  const taken = before.grams - after.grams;
  const twice = uses.filter((u) => uses.filter((o) => o.ref === u.ref).length > 1);
  console.log(`  both cooked the same pot: ${taken} g less`);
  if (!twice.length || Math.abs(taken - twice[0]!.grams) > 2)
    problems.push(`${step}: one cooking takes ${twice[0]?.grams} g, ${taken} g are gone`);
}

/** What a person types in by hand, on both phones at once. */
async function addByHand(): Promise<void> {
  const add = async (p: Phone, names: string[]) => {
    await p.page.goto('/#/list');
    await tap(button(p.page, '+ Add'), p.page.getByRole('dialog'));
    for (const name of names) {
      await p.page.getByRole('dialog').getByRole('textbox').fill(name);
      await p.page.keyboard.press('Enter');
    }
    await look(p, 'added-by-hand');
    await close(p);
  };
  await Promise.all([add(robin, ['Candles', 'Soap', 'Foil']), add(kim, ['Batteries', 'Sponges', 'Matches'])]);
  for (const p of phones) await waiting(p, 'after adding');
  await same(robin, kim, 'list');
  await numbers();
}

/** How many things are ticked, as the button says; where they stand differs between phones. */
async function ticked(p: Phone): Promise<number> {
  const said = await button(p.page, /^Done shopping/).innerText();
  return Number(/\d+/.exec(said)?.[0] ?? 0);
}

async function reload(): Promise<void> {
  await robin.page.goto('/#/list');
  await boxes(robin.page).nth(2).waitFor();
  const before = await ticked(robin);
  await tick(robin, await unticked(robin.page, 2), 'row 3');
  // At once, as somebody who puts the phone away.
  const from = performance.now();
  await reopen(robin);
  await boxes(robin.page).first().waitFor();
  took(from, 'the list after reloading');
  if ((await ticked(robin)) !== before + 1) problems.push(`${step}: a tick was lost by reloading at once`);
  await same(robin, kim, 'list');
  await numbers();
}

async function serverAway(): Promise<void> {
  for (const p of phones) await p.page.goto('/#/list');
  await boxes(robin.page).first().waitFor();
  const before = await ticked(robin);
  await stop();
  for (const p of phones) p.asked = 0;
  await tick(robin, await unticked(robin.page, 3), 'row 4');
  await tick(kim, await unticked(kim.page, 4), 'row 5');
  await robin.page.waitForTimeout(20_000);
  console.log(`  requests in 20 s without the server: ${phones.map((p) => `${p.name} ${p.asked}`)}`);
  for (const p of phones) await look(p, 'server-away');
  await start();
  const from = performance.now();
  const both = async () => (await ticked(robin)) === before + 2 && (await ticked(kim)) === before + 2;
  while (!(await both()) && performance.now() - from < 90_000) await robin.page.waitForTimeout(500);
  if (!(await both())) problems.push(`${step}: the ticks did not meet in 90 s`);
  took(from, 'both phones have both ticks, after the server is back, with nothing touched');
  await same(robin, kim, 'list');
  await numbers();
}

async function signOutAndIn(): Promise<void> {
  const { page } = robin;
  await page.goto('/#/more');
  await look(robin, 'more');
  await page.goto('/#/settings');
  await look(robin, 'settings');
  await page.goto('/#/settings/account/sign-out');
  await look(robin, 'sign-out');
  await tap(button(page, 'Sign out'), page.getByLabel('Name for signing in'));
  await look(robin, 'signed-out');
  const before = robin.asked;
  await page.waitForTimeout(15_000);
  console.log(`  requests in 15 s while signed out: ${robin.asked - before}`);
  await signIn(robin);
  await look(robin, 'signed-in-again');
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
  await numbers();
}

async function guest(): Promise<void> {
  const sheet = await meal(robin, 'Dinner', 'Sunday.{1,3}3 January');
  await look(robin, 'sunday-dinner');
  await tap(sheet.getByRole('button', { name: /^More: .*Guests/ }));
  await look(robin, 'guest');
  await close(robin);
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
  await numbers();
}

async function swap(): Promise<void> {
  const sheet = await meal(robin, 'Lunch', 'Sunday.{1,3}3 January');
  await tap(sheet.getByRole('link', { name: 'Swap' }).or(sheet.getByRole('button', { name: 'Swap' })));
  await look(robin, 'swap');
  await tap(robin.page.locator('main li button').first());
  await look(robin, 'swapped');
  await tap(button(robin.page, 'Undo'));
  await look(robin, 'swap-undone');
  await close(robin);
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
  await numbers();
}

const textSize = (page: Page, percent: number) =>
  page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), percent);

async function fits(p: Phone, what: string): Promise<void> {
  if (await p.page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    problems.push(`${step} ${p.name}: ${what} scrolls sideways`);
}

const stockRows = (page: Page) => page.locator('main li button');

/** The Stock tab's screens, as they look in both languages at both text sizes. */
async function readStock(p: Phone): Promise<void> {
  const { page } = p;
  for (const lang of ['de', 'en']) {
    await page.goto('/#/stock');
    await page.evaluate((lang) => localStorage.setItem('cave_shopping:lang', lang), lang);
    await reopen(p);
    for (const size of [100, 200]) {
      const name = `stock-${lang}-${size}`;
      const seen = async (what: string) => {
        await fits(p, `${name}-${what}`);
        await look(p, `${name}-${what}`);
      };
      await page.goto('/#/stock');
      await stockRows(page).first().waitFor();
      await textSize(page, size);
      await seen('page');
      await tap(stockRows(page).first(), page.getByRole('dialog'));
      await seen('sheet');
      await close(p);
      await page.goto('/#/stock/enter/all');
      for (const [what, word] of [
        ['raw', lang === 'de' ? 'Rinderhack' : 'beef mince'],
        ['rice', lang === 'de' ? 'Reis' : 'rice'],
      ] as const) {
        await page.getByRole('searchbox').fill(word);
        await seen(`search-${what}`);
        await tap(stockRows(page).first(), page.locator('main form'));
        await seen(`amount-${what}`);
      }
      // A food chosen and not added: "Done" asks first.
      await tap(button(page, lang === 'de' ? 'Fertig' : 'Done'), page.getByRole('dialog'));
      await seen('not-added');
      await tap(button(page, lang === 'de' ? 'Ohne das gehen' : 'Leave without it'));
      await stockRows(page).first().waitFor();
    }
  }
  await reopen(p);
}

async function enterFood(p: Phone, words: string[]): Promise<void> {
  await p.page.goto('/#/stock/enter/all');
  for (const word of words) {
    await p.page.getByRole('searchbox').fill(word);
    await tap(stockRows(p.page).first(), p.page.locator('main form'));
    await tap(button(p.page, 'Add'), p.page.getByRole('heading', { name: 'Entered just now' }));
    // Stored: the field is empty for the next one.
    await p.page.waitForFunction(
      () => !document.querySelector<HTMLInputElement>('input[type=search]')!.value,
    );
  }
  await look(p, 'entered');
}

/**
 * The first thing on the Stock page that can be used up, and what is tapped in its sheet: the
 * same one on both phones. Raw food past its date can only be thrown away.
 */
async function change(p: Phone, what: string): Promise<void> {
  await tap(stockRows(p.page).filter({ hasNotText: 'Throw it away' }).first(), p.page.getByRole('dialog'));
  await tap(p.page.getByRole('dialog').getByRole('button', { name: what, exact: true }));
  await p.page.getByRole('dialog').waitFor({ state: 'hidden' });
}

async function stockPage(): Promise<void> {
  await readStock(robin);
  await enterFood(kim, ['Reis', 'Möhre', 'Passata']);
  await same(robin, kim, 'stock');
  await change(robin, 'Used up');
  await look(robin, 'used-up');
  await tap(button(robin.page, 'Undo'));
  await same(robin, kim, 'stock');
  // The same thing, changed on both without a network.
  const before = await numbers();
  for (const p of phones) await offline(p, true);
  await change(robin, 'Used up');
  await change(kim, 'Threw away');
  for (const p of phones) await offline(p, false);
  await same(robin, kim, 'stock');
  const after = await numbers();
  if (after.grams > before.grams) problems.push(`${step}: there is more than before after two changes`);
  // Kim is reading while Robin changes something: nothing moves by itself.
  for (const p of phones) await p.page.goto('/#/stock');
  await stockRows(kim.page).first().waitFor();
  const read = await words(kim.page);
  await change(robin, 'Threw away');
  await button(kim.page, /changes? · Show$/).waitFor({ timeout: 30_000 });
  await look(kim, 'stock-waiting');
  const still = (await words(kim.page)).split('\n');
  if (!read.split('\n').every((line) => still.includes(line)))
    problems.push(`${step}: the page moved under a reader`);
  await same(robin, kim, 'stock');
}

// Offers and the choice of a shop -------------------------------------------------

/** Made up, in the words and at the sizes of a leaflet: title, cents, grams. */
const LEAFLETS: Record<string, { name: string; offers: [string, number, number][] }> = {
  'aldi-nord': {
    name: 'Aldi Nord',
    offers: [
      ['Speisezwiebeln', 149, 2500],
      ['Möhren', 99, 1000],
      ['Speisekartoffeln festkochend', 229, 2500],
      ['Haferflocken', 49, 500],
      ['Frische Eier Größe M, 10 Stück', 199, 600],
      ['Joghurt mild 3,5 % Fett', 89, 500],
    ],
  },
  kaufland: {
    name: 'Kaufland',
    offers: [
      ['Möhren', 129, 1000],
      ['Parboiled Reis', 199, 1000],
      ['Gehackte Tomaten', 59, 400],
    ],
  },
  penny: {
    name: 'Penny',
    offers: [
      ['Speisezwiebeln', 179, 2500],
      ['Rote Linsen', 179, 500],
    ],
  },
};

/** Robin switches the three shops on, as a household does before it can compare them. */
async function chooseShops(): Promise<void> {
  const { page } = robin;
  await page.goto('/#/settings');
  await tap(page.getByRole('link', { name: /^Your shops/ }), heading(page).filter({ hasText: 'Shops' }));
  for (const { name } of Object.values(LEAFLETS)) {
    const here = page.getByRole('region', { name }).getByRole('checkbox', { name: /We shop here/ });
    await tap(here, page.getByRole('region', { name }).getByRole('checkbox', { name: /their card/ }));
  }
  const kaufland = page.getByRole('region', { name: 'Kaufland' });
  await tap(kaufland.getByRole('checkbox', { name: /their card/ }));
  await kaufland.getByRole('textbox', { name: 'Branch code' }).fill('DE0000');
  await tap(button(page, 'Save the code'), kaufland.getByText(/None have arrived yet/));
  await look(robin, 'shops');
  await same(robin, kim, 'settings');
  const from = Date.now();
  const on = () => kept('select 1 from public.chains where enabled and not deleted');
  while ((await on()).length < 3 && Date.now() - from < 30_000) await page.waitForTimeout(500);
  if ((await on()).length < 3) problems.push(`${step}: the shops did not reach the server`);
}

/**
 * Offers of the three shops, written by the functions that the offer job calls. They reach some days
 * back, as runs of the days before would have left them: the shopping day may be past.
 */
async function seedOffers(): Promise<void> {
  const day = (plus: number) => new Date(Date.now() + plus * 86_400_000).toJSON().slice(0, 10);
  await database.transaction(async (query) => {
    await db.exec('set session authorization postgres');
    const [found] = await query<{ h: string }>('select household_id as h from public.people limit 1');
    const home = found!.h;
    for (const [slug, { offers }] of Object.entries(LEAFLETS)) {
      await query('select private.begin_offer_run($1, $2)', [home, slug]);
      await query('select private.replace_offers($1, $2, $3)', [
        home,
        slug,
        JSON.stringify({
          state: 'ok',
          at: new Date().toJSON(),
          offers: offers.map(([title, priceCents, grams], n) => ({
            id: String(n),
            title,
            priceCents,
            usualCents: null,
            pack: { amount: grams, unit: 'g', loose: false },
            packCount: 1,
            packText: `${grams} g`,
            hints: [],
            validFrom: day(-3),
            validTo: day(13),
            validToAssumed: false,
            condition: 'none',
          })),
          coverage: Array.from({ length: 17 }, (_, n) => ({ validOn: day(n - 3), status: 'complete' })),
          withdrawIn: [],
          counts: {},
        }),
      ]);
    }
  });
}

/** Less food at home: everything in the store is gone, as if it had been eaten or thrown away. */
async function emptyStore(): Promise<void> {
  const gone = `2-${String(Date.now()).padStart(13, '0')}-0000-00000000`;
  await database.transaction(async (query) => {
    await db.exec('set session authorization postgres');
    // Past the merge rule, which asks for a session: nobody taps through a hundred things.
    await db.exec("set local session_replication_role = 'replica'");
    await query(
      `update public.stock_lots set deleted = true, stamps = stamps || jsonb_build_object('life', $1::text),
         seq = private.next_seq(household_id), updated_at = now() where not deleted`,
      [gone],
    );
    await query("select pg_notify('caveshop', 'household:' || household_id) from public.people limit 1");
  });
}

/** The list in both languages at both text sizes, on the small phone. */
async function readList(p: Phone, what: string): Promise<void> {
  for (const lang of ['de', 'en']) {
    await p.page.goto('/#/list');
    await p.page.evaluate((lang) => localStorage.setItem('cave_shopping:lang', lang), lang);
    await reopen(p);
    for (const size of [100, 200]) {
      await boxes(p.page).first().waitFor();
      await textSize(p.page, size);
      await fits(p, `${what}-${lang}-${size}`);
      await look(p, `${what}-${lang}-${size}`);
    }
  }
  await reopen(p);
}

/** Asks for a comparison on the Offers page, opened anew. */
async function compare(p: Phone, lang: 'en' | 'de'): Promise<void> {
  const say =
    lang === 'de'
      ? { compare: 'Läden vergleichen', build: 'Planen', use: 'Diesen Plan nehmen' }
      : { compare: 'Compare shops', build: 'Build', use: 'Use this plan' };
  await p.page.goto('/#/offers');
  await p.page.evaluate((lang) => localStorage.setItem('cave_shopping:lang', lang), lang);
  await reopen(p);
  await tap(button(p.page, say.compare), button(p.page, say.build));
  const from = performance.now();
  await tap(button(p.page, say.build), button(p.page, say.use));
  took(from, 'the shops compared');
}

/** With the store full of two weeks' shopping there is nothing worth a trip, and it says so. */
async function compareFull(): Promise<void> {
  const { page } = robin;
  await compare(robin, 'en');
  await look(robin, 'nothing-to-buy');
  if (!(await page.getByRole('heading', { name: 'Nothing to buy' }).isVisible()))
    problems.push(`${step}: a full store, and still something to buy:\n${await words(page)}`);
}

async function compareShops(): Promise<void> {
  await emptyStore();
  await same(robin, kim, 'stock');
  const { page } = robin;
  for (const lang of ['de', 'en']) {
    await compare(robin, lang as 'en' | 'de');
    for (const size of [100, 200]) {
      await textSize(page, size);
      await fits(robin, `answer-${lang}-${size}`);
      await look(robin, `answer-${lang}-${size}`);
    }
    await tap(page.getByText(lang === 'de' ? /^Angebote in/ : /^Offers in/));
    await fits(robin, `offers-${lang}`);
    await look(robin, `offers-${lang}-200`);
    await textSize(page, 100);
    await look(robin, `offers-${lang}-100`);
  }
  console.log(`  the answer:\n${await words(page)}`);
  await tap(button(page, 'Use this plan'));
  const replace = button(page, 'Replace the plan');
  if (await replace.isVisible()) await tap(replace);
  await boxes(page).first().waitFor();
  await same(robin, kim, 'week');
  await same(robin, kim, 'list');
  await readList(robin, 'shops-list');

  // Kim finds that one offer is another thing.
  await kim.page.goto('/#/list');
  const offered = kim.page.locator('main li').filter({ hasText: 'Offer: ' });
  await offered.first().waitFor();
  const before = await offered.count();
  console.log(`  rows with an offer: ${before}`);
  await tap(offered.first().getByRole('button', { name: /^More for/ }), kim.page.getByRole('dialog'));
  await look(kim, 'offer-row');
  await tap(button(kim.page, 'Not this product'));
  await kim.page.getByText('That offer is not counted any more.').waitFor();
  await close(kim);
  await same(robin, kim, 'list');
  const after = await offered.count();
  if (after >= before) problems.push(`${step}: the offer still stands on ${after} rows of ${before}`);
  await numbers();
}

try {
  await run('first start', firstStart);
  await run('second phone joins', join);
  await run('plan a week', planWeek);
  await later(24);
  await run('shop on both at once', shop);
  await run('eat out', eatOut);
  await run('cook', cook);
  await run('plan next week', planNext);
  await run('shop for next week', shop);
  await later(24);
  await run('freeze', freeze);
  await run('a guest', guest);
  await run('swap and undo', swap);
  await run('two days offline, one pot cooked twice', twoDaysAway);
  await run('added by hand on both', addByHand);
  await run('reload', reload);
  await run('server stopped and started', serverAway);
  await run('the stock page', stockPage);
  await run('choose the shops', chooseShops);
  await seedOffers();
  await run('compare with a full store', compareFull);
  await run('compare the shops', compareShops);
  await run('shop at the shop that was chosen', shop);
  await run('sign out and in', signOutAndIn);
} finally {
  console.log(`first load and later requests: ${(traffic / 1024).toFixed(0)} kB`);
  const slowest = times.sort(([a], [b]) => b - a).map(([ms, what]) => `${ms} ms ${what}`);
  console.log(['slowest of all that was waited for:', ...slowest.slice(0, 6)].join('\n  '));
  console.log(unsaid(['problems:', ...problems].join('\n  ')));
  console.log(unsaid(['server said:', ...new Set(log)].slice(0, 30).join('\n  ')));
  console.log(`pictures and texts: ${out}`);
  await browser.close();
  await stop();
  await db.close();
  // For whoever runs it: anything found is a failure. After the database: closing it sets the code.
  if (problems.length > 0) process.exitCode = 1;
}
