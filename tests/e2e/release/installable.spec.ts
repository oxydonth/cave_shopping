import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { serve } from '../../../tools/build/serve.mjs';
import { expect, test, watchPolicy } from '../fixtures.ts';
import { dist, ready } from './helpers.ts';

const size = (file: string) => {
  const png = readFileSync(path.join(dist, file));
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
};

test('has a complete manifest and icons of the stated size', () => {
  const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.webmanifest'), 'utf8'));
  expect(manifest).toMatchObject({
    name: 'Cave Shopping',
    short_name: 'Meals',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
  });
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual([
    '192x192',
    '512x512',
    '512x512',
  ]);
  for (const icon of manifest.icons) expect(size(icon.src)).toBe(icon.sizes);
  expect(manifest.icons[2].purpose).toBe('maskable');
  expect(size('icons/apple-touch-icon.png')).toBe('180x180');
});

// Playwright reads the pattern to know that no fixture is wanted.
// eslint-disable-next-line no-empty-pattern
test('is installable', async ({}, testInfo) => {
  const server = await serve({ dir: dist });
  // The full browser with a profile: the headless shell and incognito never install.
  const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
    channel: 'chromium',
  });
  try {
    const violations = await watchPolicy(context);
    const page = await context.newPage();
    await page.goto(server.url);
    await ready(page);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    const session = await context.newCDPSession(page);
    const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual([]);
    expect(violations).toEqual([]);
  } finally {
    await context.close();
    await server.close();
  }
});
