// privacy: sample-data. The two people below are invented.
// The planner of the released app: its worker is stored with the app, runs without a
// connection and under the content policy, also after an update.
import { readdirSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { serve } from '../../../tools/build/serve.mjs';
import { expect, test } from '../fixtures.ts';
import { banner, copyOfBuild, deploy, dist, installed, offered, ready, variant } from './helpers.ts';

const source = new URL('../../../src/data/', import.meta.url);

/** Two invented people. */
const people = [2300, 1900].map((dailyKcal, n) => ({
  id: `person-${n}`,
  dailyKcal,
  proteinMinG: 80,
  bufferKcal: 150,
  slotShares: { breakfast: 0.25, lunch: 0.35, dinner: 0.4, snack: 0 },
  excludedLabels: [],
  excludedRecipes: [],
  avoids: [],
  usual: {},
}));

/** The built-in foods and recipes, read here as `src/data` does it in the app. */
async function catalogue() {
  const foods = JSON.parse(readFileSync(new URL('ingredients/ingredients.json', source), 'utf8')) as {
    ingredients: { id: string }[];
  };
  const recipes = [];
  for (const folder of ['german', 'persian', 'quick']) {
    for (const file of readdirSync(new URL(`recipes/${folder}/`, source)).sort()) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const { default: recipe } = (await import(new URL(`recipes/${folder}/${file}`, source).href)) as {
        default: { id: string };
      };
      recipes.push(recipe);
    }
  }
  const byId = <T extends { id: string }>(all: T[]) => all.map((one) => [one.id, one] as const);
  return { ingredients: byId(foods.ingredients), recipes: byId(recipes) };
}

/** Plans a week in the worker file of the served release, as the page does. */
async function plan(page: Page) {
  // The comparison of shops has a worker of its own, by the same name; only it reports progress.
  const assets = new URL('assets/', `file://${dist}/`);
  const [file, ...others] = readdirSync(assets).filter(
    (name) => /^worker-.*\.js$/.test(name) && !readFileSync(new URL(name, assets)).includes('onProgress'),
  );
  expect(others).toEqual([]);
  const { ingredients, recipes } = await catalogue();
  const input = {
    id: 'week',
    weekStart: '2027-01-09',
    shoppingDay: '2027-01-08',
    today: '2027-01-06',
    people,
    open: [],
    stock: [],
    seed: 1,
    freezerGrams: 1500,
    cookDays: 5,
    keep: { batches: [], meals: [] },
    recentRecipes: [],
    guests: [],
    timeLimits: {},
    ratings: {},
  };
  return page.evaluate(
    async ({ url, input, ingredients, recipes }) => {
      const response = await fetch(url);
      const worker = new Worker(url, { type: 'module' });
      const reply = await new Promise<{ result?: object; error?: string }>((resolve, reject) => {
        worker.onmessage = ({ data }) => resolve(data as { result?: object; error?: string });
        worker.onerror = () => reject(new Error('The worker did not start'));
        worker.postMessage({ ...input, ingredients: new Map(ingredients), recipes: new Map(recipes) });
      });
      worker.terminate();
      const built = reply.result as { plan?: { meals: unknown[] }; closest?: { meals: unknown[] } };
      return {
        error: reply.error,
        meals: (built.plan ?? built.closest)?.meals.length ?? 0,
        policy: response.headers.get('Content-Security-Policy') ?? '',
      };
    },
    { url: `/assets/${file}`, input, ingredients, recipes },
  );
}

const works = async (page: Page) => {
  const planned = await plan(page);
  expect(planned.error).toBeUndefined();
  expect(planned.meals).toBeGreaterThan(20);
  expect(planned.policy).toContain("script-src 'self'");
  expect(planned.policy).not.toContain("'unsafe-eval'");
};

test('plans a week without a connection', async ({ page }) => {
  const server = await serve({ dir: dist });
  try {
    await installed(page, server.url);
  } finally {
    await server.close();
  }
  await works(page);
});

test('plans a week after an update, without a connection', async ({ page }) => {
  const served = copyOfBuild(variant('a'));
  const server = await serve({ dir: served });
  try {
    await installed(page, server.url);
    deploy(variant('b'), served);
    await offered(page);
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { build?: string }).build)).toBe('b');
    await ready(page);
    await expect(banner(page)).toHaveCount(0);
  } finally {
    await server.close();
  }
  await works(page);
});
