import { test as base } from '@playwright/test';
import { serve } from '../../../tools/build/serve.mjs';
import { headersFor, readRules, send } from '../../../tools/build/static.ts';
import { expect, test, watchPolicy } from '../fixtures.ts';
import { dist, installed, ready } from './helpers.ts';

const rules = readRules(new URL('../../../tools/build/headers.json', import.meta.url).pathname);

base('blocks a planted inline script', async ({ context, page }) => {
  const violations = await watchPolicy(context);
  const server = await serve({
    dir: dist,
    override: (request, response) => {
      if (request.url !== '/planted') return false;
      const headers = { ...headersFor(rules, '/planted'), 'Content-Type': 'text/html' };
      send(response, 200, headers, '<!doctype html><script>window.planted = true;</script>');
      return true;
    },
  });
  try {
    await page.goto(`${server.url}/planted`);
    await expect.poll(() => violations).toEqual([expect.stringMatching(/^script-src.* inline$/)]);
    expect(await page.evaluate(() => 'planted' in window)).toBe(false);
  } finally {
    await server.close();
  }
});

test('the app and its worker keep to the policy on every tab', async ({ page }) => {
  const server = await serve({ dir: dist });
  try {
    await installed(page, server.url);
    for (const route of ['list', 'stock', 'offers', 'more', 'settings', 'week']) {
      await page.goto(`${server.url}/#/${route}`);
      await ready(page);
    }
  } finally {
    await server.close();
  }
});
