// The release on its real store, with its files served but no service behind /api/.
import { serve } from '../../../tools/build/serve.mjs';
import { headersFor, readRules, send } from '../../../tools/build/static.ts';
import { expect, test } from '../fixtures.ts';
import { dist, ready } from './helpers.ts';

const rules = readRules(new URL('../../../tools/build/headers.json', import.meta.url).pathname);

test('says in plain words that the home server is not there', async ({ page }) => {
  const server = await serve({
    dir: dist,
    override: (request, response) => {
      if (!request.url?.startsWith('/api/')) return false;
      // As the network's proxy answers while the service is down.
      const headers = { ...headersFor(rules, request.url), 'Content-Type': 'text/plain' };
      send(response, 502, headers, 'Bad gateway');
      return true;
    },
  });
  try {
    await page.goto(server.url);
    await ready(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome');
    await expect(page.getByText('The home server is not reachable.')).toBeVisible();
    await page.getByLabel('Name for signing in').fill('robin');
    await page.getByLabel('Password', { exact: true }).fill(['any', 'word'].join('-'));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('This needs the home server');
  } finally {
    await server.close();
  }
});
