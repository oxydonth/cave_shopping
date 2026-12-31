// Stored files must never stand in the way of an update or of the app.
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { serve } from '../../../tools/build/serve.mjs';
import { expect, test } from '../fixtures.ts';
import { attempt, copyOfBuild, deploy, installed, ready, running, variant } from './helpers.ts';

let a: string;
let b: string;
/** Bytes of the files that only the new build has: what an update must store. */
let update: number;
test.beforeAll(() => {
  [a, b] = [variant('a'), variant('b')];
  update = readdirSync(path.join(b, 'assets'))
    .filter((file) => !existsSync(path.join(a, 'assets', file)))
    .reduce((sum, file) => sum + statSync(path.join(b, 'assets', file)).size, 0);
  expect(update).toBeGreaterThan(100_000);
});

async function release() {
  const served = copyOfBuild(a);
  return { served, server: await serve({ dir: served }) };
}

/** Leaves the origin only `room` bytes more than it uses now. */
async function limit(page: Page, origin: string, room: number) {
  const session = await page.context().newCDPSession(page);
  const { usage } = await session.send('Storage.getUsageAndQuota', { origin });
  await session.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: Math.ceil(usage) + room });
}

// Room for the new build, but not for a second copy of the old one. It was a race
// between the copies and the precache, so it runs several times.
for (const times of [1.1, 3]) {
  for (let run = 1; run <= 5; run++) {
    test(`an update installs with room for ${times} times its size, run ${run}`, async ({ page }) => {
      const { served, server } = await release();
      try {
        await installed(page, server.url);
        await limit(page, server.url, Math.round(update * times));
        deploy(b, served);
        expect(await attempt(page)).toBe('installed');
      } finally {
        await server.close();
      }
    });
  }
}

test('gives up the kept files when they are in the way of an update', async ({ page }) => {
  const { served, server } = await release();
  try {
    await installed(page, server.url);
    await page.evaluate(async () => {
      const kept = await caches.open('cave_shopping:previous');
      await kept.put('/assets/large.js', new Response(new Uint8Array(3_000_000)));
    });
    await limit(page, server.url, 100_000);
    deploy(b, served);
    expect(await attempt(page)).toBe('redundant');
    expect(await attempt(page)).toBe('installed');
  } finally {
    await server.close();
  }
});

test('opens a newer release after Cache Storage was deleted', async ({ page }) => {
  const { served, server } = await release();
  try {
    await installed(page, server.url);
    await page.evaluate(async () => {
      for (const name of await caches.keys()) await caches.delete(name);
    });
    deploy(b, served);
    await page.reload();
    await ready(page);
    expect(await running(page)).toBe('b');
  } finally {
    await server.close();
  }
});
