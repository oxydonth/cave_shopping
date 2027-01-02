// The offer and price jobs as a program: `node offers.mjs <chain>`, or `prices aldi-nord`
// for the shop's own prices, which run once a week; started once a day at most by a timer. The PG* variables name the database.
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { isChain } from './fetch.ts';
import { runOfferJob } from './job.ts';
import { runPriceJob } from './prices.ts';

const args = process.argv.slice(2);
const prices = args[0] === 'prices';
const chain = args[prices ? 1 : 0];
if (!isChain(chain) || (prices && chain !== 'aldi-nord')) {
  console.error('usage: offers kaufland | aldi-nord | penny | prices aldi-nord');
  process.exit(2);
}

// Node would print a stack, which can hold the shop's address with the branch.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, () => {
    console.error(`${chain} crash`);
    process.exit(1);
  });
}

/** The content of the password's file; null if there is none. */
function secret(file: string): string | null {
  try {
    return readFileSync(file, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

const password = secret(process.env.DB_PASSWORD_FILE ?? '/run/secrets/db_offers');
const client = new pg.Client({
  user: 'caveshop_offers',
  ...(password ? { password } : {}),
  connectionTimeoutMillis: 5_000,
  statement_timeout: 30_000,
  query_timeout: 35_000,
});
// A lost connection fails the next call. Its message could quote data.
client.on('error', () => {});

try {
  await client.connect();
  const options = {
    query: async <R>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as R[],
    log: (line: string) => console.log(line),
  };
  await (prices ? runPriceJob(options) : runOfferJob(chain, options));
} catch {
  console.error(`${chain} failed`);
  process.exitCode = 1;
}
await client.end().catch(() => {});
