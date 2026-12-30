// What the server answers itself must not be answered by the service worker.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { serve } from '../../../tools/build/serve.mjs';
import { expect, test } from '../fixtures.ts';
import { copyOfBuild, dist, installed } from './helpers.ts';

const paths = [
  ['/api/me', 401, 'signedOut'],
  ['/status/', 404, 'Not found'],
  ['/config.json', 200, '0.0.0-test'],
] as const;

test('server paths stay with the server', async ({ page }) => {
  const server = await serve({ dir: dist });
  await installed(page, server.url);
  for (const [urlPath, status, text] of paths) {
    const response = await page.goto(server.url + urlPath);
    expect(response!.status(), urlPath).toBe(status);
    expect(await response!.text()).toContain(text);
    await expect(page.locator('#root')).toHaveCount(0);
  }

  await page.goto(server.url);
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
    }
    return urls;
  });
  expect(cached).toContain('/index.html');
  expect(cached.filter((urlPath) => /^\/(api\/|status\/|config\.json)/.test(urlPath))).toEqual([]);

  await server.close();
  for (const [urlPath] of paths) {
    await expect(page.goto(server.url + urlPath), urlPath).rejects.toThrow();
  }
});

// The proof that the test above can fail.
test('without its denylist line the worker would answer /api/ with the app', async ({ page }) => {
  const folder = copyOfBuild();
  const file = path.join(folder, 'sw.js');
  const worker = readFileSync(file, 'utf8');
  const changed = worker.replace('/^\\/api\\//,', '');
  expect(changed).not.toBe(worker);
  writeFileSync(file, changed);

  const server = await serve({ dir: folder });
  try {
    await installed(page, server.url);
    const response = await page.goto(`${server.url}/api/me`);
    expect(response!.status()).toBe(200);
    await expect(page.locator('#root')).toHaveCount(1);
  } finally {
    await server.close();
  }
});
