// An update is offered, and nothing reloads until a person asks for it.
import { createHash } from 'node:crypto';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { serve } from '../../../tools/build/serve.mjs';
import { expect, test } from '../fixtures.ts';
import { copyOfBuild, installed, ready } from './helpers.ts';

/** Build B: the same app with a marked page, listed with its new revision. */
function buildB(): string {
  const folder = copyOfBuild();
  const page = path.join(folder, 'index.html');
  const html = readFileSync(page, 'utf8').replace('<title>', '<meta name="build" content="b" /><title>');
  writeFileSync(page, html);
  const worker = path.join(folder, 'sw.js');
  const old = readFileSync(worker, 'utf8');
  const changed = old.replace(
    /(url:"index\.html",revision:")[0-9a-f]+/,
    `$1${createHash('md5').update(html).digest('hex')}`,
  );
  expect(changed).not.toBe(old);
  writeFileSync(worker, changed);
  return folder;
}

test('offers a new build and waits for "Reload"', async ({ page }) => {
  const folder = copyOfBuild();
  const server = await serve({ dir: folder });
  try {
    await installed(page, server.url);
    const build = page.locator('meta[name="build"]');
    const banner = page.getByText('Update available');
    await expect(banner).toHaveCount(0);

    cpSync(buildB(), folder, { recursive: true });
    // What the app does when it returns to the foreground.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(banner).toBeVisible();
    await expect(build).toHaveCount(0);

    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(build).toHaveAttribute('content', 'b');
    await ready(page);
    await expect(banner).toHaveCount(0);
  } finally {
    await server.close();
  }
});

test('"Later" hides the banner and keeps the old build', async ({ page }) => {
  const folder = copyOfBuild();
  const server = await serve({ dir: folder });
  try {
    await installed(page, server.url);
    cpSync(buildB(), folder, { recursive: true });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.getByRole('button', { name: 'Later' }).click();
    await expect(page.getByText('Update available')).toHaveCount(0);
    await expect(page.locator('meta[name="build"]')).toHaveCount(0);
  } finally {
    await server.close();
  }
});
