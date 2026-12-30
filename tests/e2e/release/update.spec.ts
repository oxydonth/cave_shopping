// An update is offered, nothing reloads until a person asks for it, and no tab
// that keeps running the old build breaks.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { serve } from '../../../tools/build/serve.mjs';
import { expect, test } from '../fixtures.ts';
import { attempt, banner, copyOfBuild, deploy, installed, offered, ready, running, variant } from './helpers.ts';

let a: string;
let b: string;
let c: string;
test.beforeAll(() => {
  [a, b, c] = [variant('a'), variant('b'), variant('c')];
});

const reload = (page: Page) => page.getByRole('button', { name: 'Reload' }).click();
const later = (page: Page) => page.getByRole('button', { name: 'Later' }).click();

async function release(folder = a) {
  const served = copyOfBuild(folder);
  return { served, server: await serve({ dir: served }) };
}

/** Loads the file that only build `a` has, as lazy code would be, without the HTTP cache. */
async function lazy(page: Page): Promise<string> {
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled', { cacheDisabled: true });
  return page.evaluate(async () => {
    const file = '/assets/lazy-a.js';
    try {
      return (await import(file)).default as string;
    } catch {
      return 'missing';
    }
  });
}

test('offers a new build and waits for "Reload"', async ({ page }) => {
  const { served, server } = await release();
  try {
    await installed(page, server.url);
    await expect(banner(page)).toHaveCount(0);

    deploy(b, served);
    await offered(page);
    expect(await running(page)).toBe('a');

    await reload(page);
    await expect.poll(() => running(page)).toBe('b');
    await ready(page);
    await expect(banner(page)).toHaveCount(0);
  } finally {
    await server.close();
  }
});

test('"Later" hides the banner until there is something newer', async ({ page }) => {
  const { served, server } = await release();
  try {
    await installed(page, server.url);
    deploy(b, served);
    await offered(page);
    await later(page);
    await expect(banner(page)).toHaveCount(0);
    expect(await running(page)).toBe('a');

    // Coming back to the app does not bring the same release up again.
    await page.evaluate(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await (await navigator.serviceWorker.getRegistration())!.update();
    });
    await expect(banner(page)).toHaveCount(0);

    deploy(c, served);
    await offered(page);
    await reload(page);
    await expect.poll(() => running(page)).toBe('c');
  } finally {
    await server.close();
  }
});

test('offers the next release after a failed update', async ({ page }) => {
  let broken = true;
  const served = copyOfBuild(a);
  const server = await serve({
    dir: served,
    override: (request, response) => {
      if (!broken || request.url !== '/assets/lazy-b.js') return false;
      response.writeHead(500);
      response.end();
      return true;
    },
  });
  try {
    await installed(page, server.url);
    deploy(b, served);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const registration = (await navigator.serviceWorker.getRegistration())!;
          return !registration.installing && !registration.waiting;
        }),
      )
      .toBe(true);
    await expect(banner(page)).toHaveCount(0);

    broken = false;
    deploy(c, served);
    await offered(page);
    await reload(page);
    await expect.poll(() => running(page)).toBe('c');
  } finally {
    await server.close();
  }
});

test('does not install a new worker beside an old page', async ({ page }) => {
  // A server that switches releases while a phone installs one.
  const oldPage = readFileSync(path.join(a, 'index.html'));
  let mixed = true;
  const served = copyOfBuild(a);
  const server = await serve({
    dir: served,
    override: (request, response) => {
      if (!mixed || !request.url?.startsWith('/index.html')) return false;
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end(oldPage);
      return true;
    },
  });
  try {
    await installed(page, server.url);
    deploy(b, served);
    expect(await attempt(page)).toBe('redundant');
    await expect(banner(page)).toHaveCount(0);

    mixed = false;
    expect(await attempt(page)).toBe('installed');
    await reload(page);
    await expect.poll(() => running(page)).toBe('b');
  } finally {
    await server.close();
  }
});

test('reloads only the tab that asked, and the other one keeps working', async ({ context, page }) => {
  const { served, server } = await release();
  try {
    await installed(page, server.url);
    const other = await context.newPage();
    await installed(other, server.url);
    await other.evaluate(() => Object.assign(window, { unsaved: 'typed' }));

    deploy(b, served);
    await offered(page);
    await offered(other);
    await reload(page);
    await expect.poll(() => running(page)).toBe('b');

    // The new worker controls the other tab now; it was not reloaded.
    await expect(banner(other)).toBeVisible();
    expect(await other.evaluate(() => (window as unknown as { unsaved?: string }).unsaved)).toBe('typed');
    expect(await running(other)).toBe('a');
    expect((await fetch(`${server.url}/assets/lazy-a.js`)).status).toBe(404);
    expect(await lazy(other)).toBe('a');

    await reload(other);
    await expect.poll(() => running(other)).toBe('b');
  } finally {
    await server.close();
  }
});

// The proof that the test above can fail.
test('without sw-keep.js the old tab would lose its files', async ({ context, page }) => {
  const without = (folder: string) => {
    const copy = copyOfBuild(folder);
    writeFileSync(path.join(copy, 'sw-keep.js'), '');
    // The worker would refuse the changed file, so drop its hash.
    const worker = path.join(copy, 'sw.js');
    const listed = readFileSync(worker, 'utf8');
    const changed = listed.replace(/(url:"sw-keep\.js",revision:"[0-9a-f]+"),integrity:"[^"]+"/, '$1');
    expect(changed).not.toBe(listed);
    writeFileSync(worker, changed);
    return copy;
  };
  const { served, server } = await release(without(a));
  try {
    await installed(page, server.url);
    const other = await context.newPage();
    await installed(other, server.url);
    expect(readFileSync(path.join(served, 'sw.js'), 'utf8')).toContain('/sw-keep.js');

    deploy(without(b), served);
    await offered(page);
    await reload(page);
    await expect.poll(() => running(page)).toBe('b');
    expect(await lazy(other)).toBe('missing');
  } finally {
    await server.close();
  }
});

/** A first visit, never reloaded. */
async function visit(page: Page, url: string) {
  await page.goto(url);
  await ready(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

test('a first visit that never reloads keeps its files through an update', async ({ context, page }) => {
  const { served, server } = await release();
  try {
    await visit(page, server.url);
    await page.evaluate(() => Object.assign(window, { unsaved: 'typed' }));
    // The first worker takes the page over without reloading it or offering anything.
    await expect(banner(page)).toHaveCount(0);
    const other = await context.newPage();
    await installed(other, server.url);
    expect(await page.evaluate(() => (window as unknown as { unsaved?: string }).unsaved)).toBe('typed');

    deploy(b, served);
    await offered(other);
    await reload(other);
    await expect.poll(() => running(other)).toBe('b');
    expect(await running(page)).toBe('a');
    expect(await lazy(page)).toBe('a');
  } finally {
    await server.close();
  }
});

test('"Reload" works on a page that no worker controls', async ({ page }) => {
  const { served, server } = await release();
  try {
    await visit(page, server.url);
    // A forced reload leaves the page uncontrolled.
    const session = await page.context().newCDPSession(page);
    await session.send('Page.reload', { ignoreCache: true });
    await page.waitForFunction(() => document.readyState === 'complete' && !navigator.serviceWorker.controller);
    await ready(page);

    deploy(b, served);
    await offered(page);
    await reload(page);
    await expect.poll(() => running(page)).toBe('b');
    await ready(page);
  } finally {
    await server.close();
  }
});
