// Renews src/prices/open/open-prices.json before a release, from the Open Prices data of
// Open Food Facts (ODbL), read over datasets-server.huggingface.co, as
// prices.openfoodfacts.org forbids programs. No user, proof or place is kept.
//
//   node --experimental-strip-types tools/open-prices/build.ts <empty folder>
//
// The folder keeps the pages fetched, so a second run asks nothing twice.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { aggregate, seenIn, type Row } from './aggregate.ts';

const MOST_REQUESTS = 40;
const PAUSE_MS = 2_000;
// only these columns leave an answer
const KEEP = [
  'type',
  'product_name',
  'product_product_name',
  'product_quantity',
  'product_categories_tags',
  'category_tag',
  'labels_tags',
  'price',
  'price_per',
  'date',
  'duplicate_of',
  'location_osm_brand',
];
const chains = (names: string[]) => `(${names.map((n) => `"location_osm_brand"='${n}'`).join(' OR ')})`;
const QUERIES = {
  cat: `"type"='CATEGORY'`,
  prod: `"type"='PRODUCT' AND ${chains(['ALDI Nord', 'Aldi Süd', 'Lidl', 'Kaufland', 'Penny', 'Netto Marken-Discount'])}`,
  rewe: `"type"='PRODUCT' AND ${chains(['REWE', 'Edeka', 'EDEKA'])}`,
};

const folder = process.argv[2];
if (!folder) throw new Error('usage: build.ts <folder for the fetched pages>');
mkdirSync(folder, { recursive: true });

const today = new Date().toISOString().slice(0, 10);
const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
let requests = 0;

async function page(name: keyof typeof QUERIES, offset: number): Promise<Row[]> {
  const file = join(folder!, `${name}-${offset}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Row[];
  if (++requests > MOST_REQUESTS) throw new Error('more requests than one renewal may make');
  await new Promise((done) => setTimeout(done, requests > 1 ? PAUSE_MS : 0));
  const where =
    `"location_osm_address_country_code"='DE' AND "currency"='EUR' AND "date">='${yearAgo}' ` +
    `AND "price_is_discounted"=false AND ${QUERIES[name]}`;
  const query = new URLSearchParams({
    dataset: 'openfoodfacts/open-prices',
    config: 'default',
    split: 'prices',
    where,
    offset: String(offset),
    length: '100',
  });
  const answer = await fetch(`https://datasets-server.huggingface.co/filter?${query}`, {
    headers: { 'user-agent': 'household-offer-reader/1.0 (private, non-commercial)' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!answer.ok) throw new Error(`refused or failed: ${answer.status}`);
  const { rows } = (await answer.json()) as { rows: { row: Record<string, unknown> }[] };
  const kept = rows.map(({ row }) =>
    Object.fromEntries(KEEP.map((key) => [key, row[key]])),
  ) as unknown as Row[];
  writeFileSync(file, JSON.stringify(kept));
  return kept;
}

const rows: Row[] = [];
for (const name of Object.keys(QUERIES) as (keyof typeof QUERIES)[]) {
  for (let offset = 0; ; offset += 100) {
    const found = await page(name, offset);
    rows.push(...found);
    if (found.length < 100) break;
  }
}

const foods = aggregate(rows.flatMap((row) => seenIn(row) ?? []));
const lines = foods.map((food) => JSON.stringify(food)).join(',\n');
writeFileSync(
  new URL('../../src/prices/open/open-prices.json', import.meta.url),
  `{"source": "Open Prices (Open Food Facts)", "license": "ODbL 1.0", "read": "${today}", "foods": [\n${lines}\n]}\n`,
);
console.log(`rows ${rows.length}, foods ${foods.length}, requests ${requests}`);
