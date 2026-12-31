// privacy: sample-data
// Two invented households in one prepared database: A (person-a, person-b) with a
// row in every table of the catalogue, and B (person-c). Also three test tables
// registered like the private and shared ones a later package brings.
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { rowId } from '../../src/sync/ids.ts';
import { sampleRows, SAMPLE_IDS } from '../../src/sync/sample.ts';
import { makeStamp, type Rank } from '../../src/sync/stamp.ts';
import { groupsOf, isTableName, snake } from '../../src/sync/tables.ts';
import {
  asOwner,
  asUser,
  createHousehold,
  migrate,
  open,
  rows,
  signIn,
  type Device,
  type Image,
} from './harness.ts';

export const personA = SAMPLE_IDS.personA;
export const personB = SAMPLE_IDS.personB;

/** Lies before every stamp a test writes later. */
export const SAMPLE_MS = Date.parse('2026-01-01T00:00:00Z');

export const stamp = (ms: number = Date.now() - 10_000, rank: Rank = 1, device = 'aaaaaaaa'): string =>
  makeStamp(rank, ms, device);

export type Columns = Record<string, unknown>;
export interface Sent {
  table: string;
  row: Columns;
}

/** A row as a phone sends it: all columns, and a stamp for each group given. */
export function sent(table: string, id: string, columns: Columns, groups: string[], at = stamp()): Sent {
  const stamps = Object.fromEntries([...groups, 'life'].map((group) => [group, at]));
  return { table, row: { id, deleted: false, stamps, ...columns } };
}

const fixtureSql = `
  create table public.t_weight (person_id uuid not null, date date not null, kg numeric check (kg between 20 and 400));
  select private.register_table('t_weight', 200, '{person_id,date}', '{"kg": ["kg"]}',
    owner => 'person_id', read => 'shareable');
  create table public.t_prefs (person_id uuid not null, height_cm numeric);
  select private.register_table('t_prefs', 201, '{person_id}', '{"height": ["height_cm"]}',
    owner => 'person_id', read => 'owner');
  create table public.t_ratings (person_id uuid not null, recipe_id text not null, value smallint);
  select private.register_table('t_ratings', 202, '{person_id,recipe_id}', '{"rating": ["value"]}',
    owner => 'person_id');
`;

export const ID = {
  weightA: '10000000-0000-4000-8000-000000000001',
  weightB: '10000000-0000-4000-8000-000000000002',
  prefsA: '10000000-0000-4000-8000-000000000003',
  ratingA: '10000000-0000-4000-8000-000000000004',
};

export interface Registered {
  name: string;
  position: number;
  fixed: string[];
  groups: Record<string, string[]>;
  owner_column: string | null;
  read_by: 'household' | 'shareable' | 'owner';
  writer: 'people' | 'server';
}

export const registry = (db: PGlite): Promise<Registered[]> =>
  rows<Registered>(db, 'select * from private.synced_tables order by position');

/** The invented rows of src/sync/sample.ts, as far as the database has their tables. */
export function sampleServerRows(tables: Registered[]): Sent[] {
  const known = new Set(tables.map((t) => t.name));
  return sampleRows()
    .filter((r) => known.has(r.table))
    .map(({ table, id, patch }) => {
      if (!isTableName(table)) throw new Error(table);
      const columns = Object.fromEntries(Object.entries(patch).map(([k, v]) => [snake(k), v]));
      return sent(
        table,
        id ?? rowId(table, patch),
        columns,
        Object.keys(groupsOf(table)).filter((g) => g !== 'life'),
        stamp(SAMPLE_MS),
      );
    });
}

export interface Head {
  status: string;
  household_id?: string;
  person_id?: string | null;
  revoked?: string | null;
  epoch?: string;
  wipes?: string[];
}
export interface Pushed extends Head {
  rows: { table: string; row: Columns & { seq: number; stamps: Record<string, string> } }[];
  rejected: { index: number; table: string | null; id: string | null; code: string }[];
}
export interface Pulled extends Head {
  rows: { table: string; row: Columns & { id: string; seq: number } }[];
  next: number;
  more: boolean;
}

export interface Known {
  epoch?: string | null;
  client?: number;
  wipes?: string[];
}

export function push(db: PGlite, device: Device | null, items: unknown, known: Known = {}): Promise<Pushed> {
  return asUser(db, device, async () => {
    const [made] = await rows<{ r: Pushed }>(db, 'select public.push($1, $2, $3, $4) as r', [
      known.epoch ?? null,
      known.client ?? 1,
      typeof items === 'string' ? items : JSON.stringify(items),
      known.wipes ?? [],
    ]);
    return made!.r;
  });
}

export function pull(db: PGlite, device: Device | null, since = 0, known: Known = {}): Promise<Pulled> {
  return asUser(db, device, async () => {
    const [made] = await rows<{ r: Pulled }>(db, 'select public.pull($1, $2, $3, $4) as r', [
      since,
      known.epoch ?? null,
      known.client ?? 1,
      known.wipes ?? [],
    ]);
    return made!.r;
  });
}

export const claim = (db: PGlite, device: Device | null, person: string): Promise<boolean> =>
  asUser(db, device, async () => {
    const [made] = await rows<{ r: boolean }>(db, 'select private.claim_person($1) as r', [person]);
    return made!.r;
  });

export const setShare = (db: PGlite, device: Device | null, table: string, on: boolean): Promise<boolean> =>
  asUser(db, device, async () => {
    const [made] = await rows<{ r: boolean }>(db, 'select private.set_share($1, $2) as r', [table, on]);
    return made!.r;
  });

export interface World {
  db: PGlite;
  /** Household A and B. */
  home: string;
  other: string;
  a: Device;
  b: Device;
  c: Device;
  /** A session of person-a that has run out. */
  old: Device;
}

export interface Prepared extends Omit<World, 'db'> {
  image: Image;
}

/** Once per test file; every test then starts from a copy. */
export async function prepare(): Promise<Prepared> {
  const db = await open();
  await migrate(db);
  await asOwner(db, async () => {
    await db.exec(fixtureSql);
  });

  const home = await createHousehold(db, ['person-a', 'person-b']);
  const other = await createHousehold(db, ['person-c']);
  const old = (await signIn(db, 'person-a')).device;
  const a = (await signIn(db, 'person-a')).device;
  const b = (await signIn(db, 'person-b')).device;
  const c = (await signIn(db, 'person-c')).device;
  // After the other sign-ins, which clear away what has run out.
  await db.query(
    "update private.sessions set expires_at = now() - interval '1 second' where token_hash = $1",
    [old.token],
  );

  const all = sampleServerRows(await registry(db));
  const written = (server: boolean) =>
    all.filter(
      (r) => ['person_shares', 'offers', 'offer_coverage', 'offer_sources'].includes(r.table) === server,
    );
  const fine = async (device: Device, items: Sent[]) => {
    const reply = await push(db, device, items);
    if (reply.status !== 'ok' || reply.rejected.length > 0) throw new Error(JSON.stringify(reply.rejected));
  };
  await fine(a, written(false));
  await claim(db, a, personA);
  await claim(db, b, personB);
  await fine(a, [
    sent(
      't_weight',
      ID.weightA,
      { person_id: personA, date: '2027-01-04', kg: 61.5 },
      ['kg'],
      stamp(SAMPLE_MS),
    ),
    sent('t_prefs', ID.prefsA, { person_id: personA, height_cm: 171 }, ['height'], stamp(SAMPLE_MS)),
    sent(
      't_ratings',
      ID.ratingA,
      { person_id: personA, recipe_id: 'soup', value: 1 },
      ['rating'],
      stamp(SAMPLE_MS),
    ),
  ]);
  await fine(b, [
    sent(
      't_weight',
      ID.weightB,
      { person_id: personB, date: '2027-01-04', kg: 72.5 },
      ['kg'],
      stamp(SAMPLE_MS),
    ),
  ]);
  await asOwner(db, async () => {
    for (const { table, row } of written(true)) {
      await db.query(
        `insert into public.${table} select * from jsonb_populate_record(null::public.${table}, $1)`,
        [JSON.stringify({ ...row, household_id: home, seq: 0, updated_at: '2026-01-01T00:00:00Z' })],
      );
    }
  });
  // Household B has a person of its own.
  await fine(c, [sent('people', rowId('people', { position: 1 }), { position: 1 }, [])]);
  await claim(db, c, rowId('people', { position: 1 }));

  const image = await db.dumpDataDir('none');
  await db.close();
  return { image, home, other, a, b, c, old };
}

export async function world(prepared: Prepared): Promise<World> {
  const { image, ...rest } = prepared;
  return { ...rest, db: await open(image) };
}

export const newId = (): string => randomUUID();

/** Everything that is stored, for "unchanged" comparisons. */
export async function contents(db: PGlite, household?: string): Promise<Record<string, unknown[]>> {
  const all: Record<string, unknown[]> = {};
  for (const { name } of await registry(db)) {
    const found = await rows<{ r: unknown }>(
      db,
      `select to_jsonb(x) as r from public."${name}" x where $1::uuid is null or household_id = $1 order by household_id, id`,
      [household ?? null],
    );
    all[name] = found.map((f) => f.r);
  }
  return all;
}

/** Changes one function of an open database, for a deliberately broken version. */
export async function breakFunction(db: PGlite, signature: string, find: string, put: string): Promise<void> {
  const [made] = await rows<{ d: string }>(db, 'select pg_get_functiondef($1::regprocedure) as d', [
    signature,
  ]);
  if (!made!.d.includes(find)) throw new Error(`not in ${signature}: ${find}`);
  await asOwner(db, async () => {
    await db.exec(made!.d.replace(find, () => put));
  });
}

export const own = (db: PGlite, sql: string): Promise<void> =>
  asOwner(db, async () => {
    await db.exec(sql);
  });
