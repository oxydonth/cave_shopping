import { serve } from '../../../tools/build/serve.mjs';
import { expect, test } from '../fixtures.ts';
import { dist, ready } from './helpers.ts';

test('opens without a connection', async ({ page }) => {
  const server = await serve({ dir: dist });
  await page.goto(server.url);
  await ready(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await server.close();
  await expect(fetch(server.url)).rejects.toThrow();

  await page.reload();
  await ready(page);
  await page.goto(`${server.url}/#/list`);
  await page.reload();
  await ready(page);
  await expect(page).toHaveURL(/#\/list$/);
});
