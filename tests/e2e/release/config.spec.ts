// The app renders whatever the server says about itself.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { serve } from '../../../tools/build/serve.mjs';
import { expect, test } from '../fixtures.ts';
import { dist, ready } from './helpers.ts';

const KEY = 'cave_shopping:config';

const answer = (status: number, body: string) => (response: ServerResponse) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(body);
};

const replies: [string, (response: ServerResponse) => void][] = [
  ['no file', answer(404, '')],
  ['a slow server', () => {}],
  ['a wrong shape', answer(200, '{"release":7}')],
  ['format 2', answer(200, '{"format":2,"release":"2.0.0"}')],
];

for (const [name, reply] of replies) {
  test(`renders with ${name} and stores nothing`, async ({ page }) => {
    const override = (request: IncomingMessage, response: ServerResponse) => {
      if (request.url !== '/config.json') return false;
      reply(response);
      return true;
    };
    const server = await serve({ dir: dist, override });
    try {
      await page.goto(server.url);
      await ready(page);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBeNull();
    } finally {
      await server.close();
    }
  });
}

test('a stored copy survives a bad reply and a stopped server', async ({ page }) => {
  let bad = false;
  let asked = 0;
  const server = await serve({
    dir: dist,
    override: (request, response) => {
      if (request.url !== '/config.json') return false;
      asked++;
      if (!bad) return false;
      answer(200, '{"format":2}')(response);
      return true;
    },
  });
  const stored = () => page.evaluate((key) => localStorage.getItem(key), KEY);
  const good = '{"format":1,"release":"0.0.0-test"}';

  await page.goto(server.url);
  await expect.poll(stored).toBe(good);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

  bad = true;
  const before = asked;
  await page.reload();
  await ready(page);
  await expect.poll(() => asked).toBeGreaterThan(before);
  expect(await stored()).toBe(good);

  await server.close();
  await page.reload();
  await ready(page);
  expect(await stored()).toBe(good);
});
