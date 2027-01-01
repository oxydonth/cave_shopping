// The offer job as a program: `node offers.mjs <chain>`, started once a day at most
// by a timer. The PG* variables name the database.
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { isChain } from './fetch.ts';
import { runOfferJob } from './job.ts';

const [chain] = process.argv.slice(2);
if (!isChain(chain)) {
  console.error('usage: offers kaufland | aldi-nord | penny');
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
  await runOfferJob(chain, {
    query: async <R>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as R[],
    log: (line) => console.log(line),
  });
} catch {
  console.error(`${chain} failed`);
  process.exitCode = 1;
}
await client.end().catch(() => {});
