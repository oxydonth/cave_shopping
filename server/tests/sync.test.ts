// push and pull: the merge rule, one bad row, the status of a reply, and new columns.
import { beforeAll, describe, expect, it } from 'vitest';
import { MILK_CHOICE } from '../../src/domain/milk.ts';
import { moveBack, parseStamp } from '../../src/sync/stamp.ts';
import { create, type Db } from './db.ts';
import { asOwner, asUser, createHousehold, heardBy, migrate, rows, signIn, type Device } from './harness.ts';
import { rowId } from '../../src/sync/ids.ts';
import { CLIENT, fromServer } from '../../src/sync/engine.ts';
import { toSyncData } from '../../src/sync/map.ts';
import type { StoredRow } from '../../src/sync/merge.ts';
import { SAMPLE_IDS } from '../../src/sync/sample.ts';
import type { TableName } from '../../src/sync/tables.ts';
import {
  breakFunction,
  contents,
  newId,
  own,
  personA,
  personB,
  prepare,
  pull,
  push,
  sent,
  stamp,
  world,
  type Columns,
  type Known,
  type Prepared,
  type World,
} from './world.ts';

let prepared: Prepared;
beforeAll(async () => {
  prepared = await prepare();
}, 60_000);

async function withWorld<T>(fn: (w: World) => Promise<T>): Promise<T> {
  const w = await world(prepared);
  try {
    return await fn(w);
  } finally {
    await w.db.close();
  }
}

type Row = Columns & { seq: number; stamps: Record<string, string> };

const stored = async (w: World, table: string, id: string): Promise<Row | undefined> => {
  const [found] = await rows<{ r: Row }>(
    w.db,
    `select to_jsonb(x) as r from public.${table} x where id = $1 and household_id = $2`,
    [id, w.home],
  );
  return found?.r;
};

const codes = (reply: { rejected: { code: string }[] }) => reply.rejected.map((r) => r.code);

const soon = () => Date.now() - 100_000;

// Ranks ------------------------------------------------------------------------

async function ranks(w: World): Promise<void> {
  const t = soon();
  const plan = newId();
  await push(w.db, w.a, [sent('week_plans', plan, { week_start: '2027-02-07' }, [])]);
  const batch = async (order: 'cooked first' | 'swap first') => {
    const id = newId();
    const fresh = { plan_id: plan, recipe_id: 'soup', scale: 1, cooked_on: null };
    await push(w.db, w.a, [sent('batches', id, fresh, ['what'], stamp(t))]);
    const cooked = sent('batches', id, { ...fresh, cooked_on: '2027-02-08' }, ['what'], stamp(t + 1, 2));
    const swap = sent(
      'batches',
      id,
      { ...fresh, recipe_id: 'stew' },
      ['what'],
      stamp(t + 1000, 1, 'bbbbbbbb'),
    );
    for (const change of order === 'cooked first' ? [cooked, swap] : [swap, cooked]) {
      await push(w.db, w.b, [change]);
    }
    expect(await stored(w, 'batches', id), order).toMatchObject({
      recipe_id: 'soup',
      cooked_on: '2027-02-08',
    });
    // Who saw "cooked" can take it back.
    await push(w.db, w.b, [sent('batches', id, fresh, ['what'], stamp(t + 9999, 2, 'bbbbbbbb'))]);
    expect((await stored(w, 'batches', id))!.cooked_on).toBeNull();
  };
  await batch('cooked first');
  await batch('swap first');

  for (const order of ['person first', 'app first']) {
    const id = newId();
    await push(w.db, w.a, [sent('pots', id, { name: 'Pot' }, ['name'], stamp(t))]);
    const byHand = sent('pots', id, { name: 'By hand' }, ['name'], stamp(t + 1));
    const byApp = sent('pots', id, { name: 'By app' }, ['name'], stamp(t + 9000, 0));
    for (const change of order === 'person first' ? [byHand, byApp] : [byApp, byHand]) {
      await push(w.db, w.a, [change]);
    }
    expect((await stored(w, 'pots', id))!.name, order).toBe('By hand');
  }
}

async function wrongClocks(w: World): Promise<void> {
  const id = newId();
  const ahead = Date.parse('2090-01-01T00:00:00Z');
  const named = (name: string, at: string) => sent('pots', id, { name }, ['name'], at);
  await push(w.db, w.a, [named('first', stamp(ahead))]);
  const first = (await stored(w, 'pots', id))!.stamps.name!;
  expect(Number(first.slice(2, 15))).toBeLessThan(Date.now() + 1000);
  await push(w.db, w.a, [named('second', stamp(ahead + 1))]);
  expect((await stored(w, 'pots', id))!.name).toBe('second');
  await new Promise((done) => setTimeout(done, 5));
  await push(w.db, w.b, [named('right clock', stamp(Date.now()))]);
  expect((await stored(w, 'pots', id))!.name).toBe('right clock');
}

// Rows --------------------------------------------------------------------------

async function missingStamps(w: World): Promise<void> {
  const id = newId();
  const t = soon();
  // A phone that does not know the group `name` creates and edits a row.
  await push(w.db, w.a, [sent('pots', id, { empty_g: 1 }, ['weight'], stamp(t))]);
  expect((await stored(w, 'pots', id))!.name).toBeNull();
  await push(w.db, w.b, [
    sent('pots', id, { name: 'Named', empty_g: 1 }, ['name', 'weight'], stamp(t - 5000)),
  ]);
  expect(await stored(w, 'pots', id)).toMatchObject({ name: 'Named', empty_g: 1 });
  const reply = await push(w.db, w.a, [sent('pots', id, { empty_g: 2 }, ['weight'], stamp(t + 1))]);
  expect(reply.rejected).toEqual([]);
  expect(await stored(w, 'pots', id)).toMatchObject({ name: 'Named', empty_g: 2 });
}

async function oneBadRow(w: World): Promise<void> {
  const good = () => sent('pots', newId(), { name: 'Good' }, ['name']);
  const bad = {
    value: sent('pots', newId(), { empty_g: 'heavy' }, ['weight']),
    rule: sent('pots', newId(), { empty_g: -1 }, ['weight']),
    stamp: sent('pots', newId(), { name: 'x' }, ['name'], 'yesterday'),
    nul: sent('pots', newId(), { name: 'a\u0000b' }, ['name']),
    half: sent('pots', newId(), { name: 'a\ud83db' }, ['name']),
    noLife: { table: 'pots', row: { id: newId(), stamps: { name: stamp() } } },
    table: sent('no_such_table', newId(), {}, []),
    server: sent('offers', newId(), { chain: 'shop-a' }, []),
    foreign: sent('pots', newId(), { household_id: w.other }, []),
    // A suggestion is accepted or seen; a rating has its day.
    declined: sent(
      'target_notes',
      newId(),
      { person_id: personA, date: '2027-01-05', answer: 'declined' },
      [],
    ),
    undated: sent('ratings', newId(), { person_id: personA, recipe_id: 'soup', value: 1 }, ['rating']),
  };
  const sentRows = [good(), ...Object.values(bad).flatMap((row) => [row, good()]), 7];
  const reply = await push(w.db, w.a, sentRows);
  expect(reply.status).toBe('ok');
  expect(reply.rows).toHaveLength(Object.keys(bad).length + 1);
  expect(codes(reply).sort()).toEqual(
    [
      '22023',
      '22023',
      '22023',
      '22P02',
      '22P02',
      '22P05',
      '23502',
      '23514',
      '23514',
      '42501',
      'read_only',
      'unknown_table',
    ].sort(),
  );
  // Each refusal names its place in the call.
  expect(reply.rejected.map((r) => r.index).sort((a, b) => a - b)).toEqual(
    sentRows.map((_, i) => i).filter((i) => i % 2 === 1 || i === sentRows.length - 1),
  );
}

async function parentsFirst(w: World): Promise<void> {
  const plan = newId();
  const batch = sent('batches', newId(), { plan_id: plan, recipe_id: 'soup' }, ['what']);
  const early = await push(w.db, w.a, [batch]);
  expect(codes(early)).toEqual(['23503']);
  const together = await push(w.db, w.a, [batch, sent('week_plans', plan, { week_start: '2027-02-07' }, [])]);
  expect(together.rejected).toEqual([]);
  expect(together.rows.map((r) => r.table)).toEqual(['week_plans', 'batches']);
}

async function sameAgain(w: World): Promise<void> {
  const row = sent('pots', newId(), { name: 'One' }, ['name']);
  const first = await push(w.db, w.a, [row]);
  const cursor = (await pull(w.db, w.b)).next;
  const again = await push(w.db, w.a, [row]);
  expect(again.rows[0]!.row.seq).toBe(first.rows[0]!.row.seq);
  expect((await pull(w.db, w.b, cursor)).rows).toEqual([]);
  // Fixed columns never change, unknown ones are ignored.
  const meal = (await contents(w.db, w.home)).week_plans![0] as { id: string; week_start: string };
  await push(w.db, w.a, [
    sent(
      'week_plans',
      meal.id,
      { week_start: '2030-01-06', chosen: false, colour: 'red' },
      ['chosen'],
      stamp(Date.now()),
    ),
  ]);
  expect(await stored(w, 'week_plans', meal.id)).toMatchObject({
    week_start: meal.week_start,
    chosen: false,
  });
}

async function notAnotherHousehold(w: World): Promise<void> {
  const id = newId();
  await push(w.db, w.a, [sent('pots', id, { name: 'Ours' }, ['name'])]);
  await expect(
    asUser(w.db, w.a, () =>
      w.db.query('update public.pots set household_id = $1 where id = $2', [w.other, id]),
    ),
  ).rejects.toThrow('not this household');
}

// Pages -------------------------------------------------------------------------

/** One row more than a call takes or returns. */
const TOO_MANY = 2001;
const FULL = TOO_MANY - 1;

async function pages(w: World): Promise<void> {
  const cursor = (await pull(w.db, w.a)).next;
  const many = (n: number) => Array.from({ length: n }, () => sent('pots', newId(), { name: 'p' }, ['name']));
  expect((await push(w.db, w.a, many(FULL))).rows).toHaveLength(FULL);
  await push(w.db, w.a, many(1));
  const first = await pull(w.db, w.b, cursor);
  expect(first.rows).toHaveLength(FULL);
  expect(first.more).toBe(true);
  const rest = await pull(w.db, w.b, first.next);
  expect(rest.rows).toHaveLength(1);
  expect(rest.more).toBe(false);
  expect(rest.next).toBeGreaterThan(first.next);
  const empty = await pull(w.db, w.b, rest.next);
  expect(empty).toMatchObject({ rows: [], next: rest.next, more: false });
  await expect(
    push(
      w.db,
      w.a,
      Array.from({ length: TOO_MANY }, () => 1),
    ),
  ).rejects.toThrow('more than');
  await expect(push(w.db, w.a, { table: 'pots' })).rejects.toThrow('not a list');
}

// The status of a reply ----------------------------------------------------------

async function statuses(w: World): Promise<void> {
  const row = () => [sent('pots', newId(), { name: 'Late' }, ['name'])];
  const count = async () => (await contents(w.db, w.home)).pots!.length;
  const before = await count();
  const epoch = (await pull(w.db, w.a)).epoch!;
  const both = async (known: Known) => {
    const reply = await push(w.db, w.a, row(), known);
    expect((await pull(w.db, w.a, 0, known)).status).toBe(reply.status);
    return reply.status;
  };
  const newEpoch = async (kind: string) => {
    const [made] = await rows<{ epoch: string }>(
      w.db,
      'insert into private.epochs (household_id, kind) values ($1, $2) returning epoch',
      [w.home, kind],
    );
    return made!.epoch;
  };

  expect((await push(w.db, null, row())).status).toBe('no_household');
  expect((await pull(w.db, null)).status).toBe('no_household');
  await own(w.db, 'update private.meta set min_client = 5');
  expect(await both({ epoch, client: 4 })).toBe('upgrade');
  await own(w.db, 'update private.meta set min_client = 1');

  const stranger = newId();
  expect(await both({ epoch, wipes: [stranger] })).toBe('wipeUnknown');
  expect(await count()).toBe(before);
  expect(await both({ epoch })).toBe('ok');
  expect(await both({ epoch: null })).toBe('ok');

  await newEpoch('restored');
  expect(await both({ epoch })).toBe('restored');
  expect(await both({ epoch, wipes: [stranger] })).toBe('wipeUnknown');

  const wipe = await newEpoch('wiped');
  const held = await count();
  expect(await both({ epoch })).toBe('reset');
  // A phone that has lost or garbled its epoch brings nothing back either.
  expect(await both({ epoch: newId() })).toBe('reset');
  expect(await both({ epoch, wipes: [stranger] })).toBe('reset');
  expect(await count()).toBe(held);
  expect(await both({ epoch, wipes: [wipe] })).toBe('restored');
  const current = await pull(w.db, w.a, 0, { wipes: [wipe] });
  expect(current.wipes).toEqual([wipe]);
  expect(await both({ epoch: current.epoch!, wipes: [wipe] })).toBe('ok');
}

// Versions ----------------------------------------------------------------------

async function newColumn(w: World): Promise<void> {
  const id = newId();
  const t = soon();
  // A new app against the old database: nothing is lost, the new stamp is not confirmed.
  const early = await push(w.db, w.a, [
    sent('pots', id, { name: 'Old', colour: 'red' }, ['name', 'colour'], stamp(t)),
  ]);
  expect(early.rejected).toEqual([]);
  expect(early.rows[0]!.row.stamps.colour).toBeUndefined();

  await own(w.db, "select private.add_column('pots', 'colour', 'text', 'colour')");
  const filled = await push(w.db, w.a, [
    sent('pots', id, { name: 'Old', colour: 'red' }, ['name', 'colour'], stamp(t)),
  ]);
  expect(filled.rows[0]!.row).toMatchObject({ colour: 'red' });
  // The old app edits the row and creates one, without the column.
  const later = await push(w.db, w.b, [
    sent('pots', id, { name: 'Renamed' }, ['name'], stamp(t + 1)),
    sent('pots', newId(), { name: 'Plain' }, ['name']),
  ]);
  expect(later.rejected).toEqual([]);
  expect(await stored(w, 'pots', id)).toMatchObject({ name: 'Renamed', colour: 'red' });
  const seen = await pull(w.db, w.b);
  expect(seen.rows.find((r) => r.row.id === id)!.row.colour).toBe('red');

  await expect(own(w.db, "select private.add_column('pots', 'shade', 'text', 'name')")).rejects.toThrow(
    'own',
  );
  await expect(own(w.db, "select private.add_column('pots', 'Shade', 'text', 'shade')")).rejects.toThrow(
    'named',
  );
}

/** An app from before the columns of lactose-free.md, which knows none of them. */
async function oldAppBesideMilk(w: World): Promise<void> {
  let at = soon();
  const both = async (table: string, id: string, columns: Columns, group: string) => {
    const reply = await push(w.db, w.b, [sent(table, id, columns, [group], stamp(++at))]);
    expect(reply.rejected).toEqual([]);
    return stored(w, table, id);
  };
  const { batch, plan, note } = SAMPLE_IDS;
  expect(await both('people', personA, { position: 1, display_name: 'Old' }, 'name')).toMatchObject({
    display_name: 'Old',
    milk: 'lactoseFree',
    milk_fine: ['ripened'],
  });
  const swaps = { yoghurt: 'yoghurt-lactose-free' };
  expect(await both('batches', batch, { plan_id: plan, cook_date: '2027-01-05' }, 'when')).toMatchObject({
    swaps,
  });
  // With the dish go its swaps: a pot the old app cooks counts as ordinary.
  expect(await both('batches', batch, { plan_id: plan, recipe_id: 'ash', scale: 1 }, 'what')).toMatchObject({
    recipe_id: 'ash',
    swaps: null,
  });
  expect(await both('household_items', note, { text: 'Old foil' }, 'text')).toMatchObject({
    text: 'Old foil',
    made_of: { recipeId: 'lentil-stew', swaps: {} },
  });
}

async function registerRefuses(w: World): Promise<void> {
  const register = async (columns: string, fixed: string, groups: string, rest = '') => {
    await own(w.db, `create table public.t_new (${columns})`);
    try {
      await own(w.db, `select private.register_table('t_new', 300, '${fixed}', '${groups}'${rest})`);
    } finally {
      await own(w.db, 'drop table public.t_new');
      await own(w.db, "delete from private.synced_tables where name = 't_new'");
    }
  };
  await expect(register('a text, b text', '{a}', '{}')).rejects.toThrow('not exactly');
  await expect(register('a text', '{a}', '{"g": ["a"]}')).rejects.toThrow('not exactly');
  await expect(register('a text', '{a,b}', '{}')).rejects.toThrow('not exactly');
  await expect(register('"A" text', '{A}', '{}')).rejects.toThrow('not exactly');
  await expect(register('a text', '{a}', '{}', ", read => 'owner'")).rejects.toThrow('owner');
  await expect(register('a text', '{a}', '{}', ", owner => 'b'")).rejects.toThrow('owner');
  await register('a text', '{a}', '{}');
}

/** One row for a week's shops: accepted on both phones, the later tap stands whole. */
async function acceptedWeeks(w: World): Promise<void> {
  const planId = newId();
  const id = rowId('accepted_weeks', { planId });
  await push(w.db, w.a, [sent('week_plans', planId, { week_start: '2027-03-07' }, [])]);
  const t = soon();
  const row = (chain: string, at: number, more: Columns = {}) =>
    sent(
      'accepted_weeks',
      id,
      {
        plan_id: planId,
        choices: { rice: { chain, grams: 500, packs: [{ grams: 500, count: 1 }], quotes: [] } },
        totals: { chains: [chain], main: chain, tillCents: 199, tripDay: '2027-03-06' },
        usual: null,
        accepted_at: '2027-03-05T09:00:00.000Z',
        ...more,
      },
      ['accepted'],
      stamp(at),
    );
  expect((await push(w.db, w.b, [row('shop-b', t + 1000)])).rejected).toEqual([]);
  await push(w.db, w.a, [row('shop-a', t)]);
  expect(await stored(w, 'accepted_weeks', id)).toMatchObject({ totals: { main: 'shop-b' }, usual: null });
  const pulled = (await pull(w.db, w.a)).rows!.filter((r) => r.table === 'accepted_weeks');
  expect(pulled.map((r) => r.row.id)).toContain(id);
  // Far more than a week needs, and what is no week at all.
  const long = 'x'.repeat(500_000);
  for (const bad of [
    { choices: { rice: long } },
    { totals: { chains: [long.slice(0, 2500)] } },
    { usual: { chain: long.slice(0, 500), tillCents: 1 } },
    { accepted_at: long.slice(0, 41) },
    { choices: [] },
    { usual: 'none' },
  ])
    expect(codes(await push(w.db, w.a, [row('shop-a', t + 2500, bad)])), Object.keys(bad)[0]).toEqual([
      '23514',
    ]);
  // Never without its week.
  const gone = newId();
  const orphan = row('shop-a', t + 3000, { id: rowId('accepted_weeks', { planId: gone }), plan_id: gone });
  expect(codes(await push(w.db, w.a, [orphan]))).toEqual(['23503']);
}

// -----------------------------------------------------------------------------

/**
 * A phone three days ahead whose first reply is lost. The other phone writes in
 * between, and then the first one tries again with what it has stored.
 */
async function secondTry(w: World, beforeSending: typeof moveBack): Promise<string> {
  const id = newId();
  await push(w.db, w.a, [sent('pots', id, { name: 'Old' }, ['name'], stamp(soon()))]);
  const serverNow = (await pull(w.db, w.a)).server_now!;
  const typed = sent('pots', id, { name: 'Written first' }, ['name'], stamp(serverNow + 3 * 86_400_000));
  const [row] = beforeSending([typed.row as Columns & { stamps: Record<string, string> }], serverNow);
  const kept = { table: 'pots', row: row! };
  await push(w.db, w.a, [kept]);
  // The other phone has the entry by now: what it writes then is after it.
  const found = await pull(w.db, w.b);
  const seen = found.rows!.find((r) => r.row.id === id)!.row.stamps as Record<string, string>;
  const later = Math.max(found.server_now!, parseStamp(seen.name)!.ms);
  await push(w.db, w.b, [
    sent('pots', id, { name: 'Written second' }, ['name'], stamp(later + 1, 1, 'bbbbbbbb')),
  ]);
  await new Promise((done) => setTimeout(done, 20));
  await push(w.db, w.a, [kept]);
  return (await stored(w, 'pots', id))!.name as string;
}

const CASES = {
  ranks,
  'wrong clocks': wrongClocks,
  'missing stamps': missingStamps,
  'one bad row': oneBadRow,
  'parents first': parentsFirst,
  'the same again': sameAgain,
  'no row moves to another household': notAnotherHousehold,
  pages,
  statuses,
  'a new column': newColumn,
  'an app without the columns of lactose-free': oldAppBesideMilk,
  'register_table refuses': registerRefuses,
  'the shops a week was accepted with': acceptedWeeks,
};

/** The migrations of a release before lactose-free. */
const before = (name: string) => name < '202612310905';

// "No milk at all" was a label like the others then: it is never lost.
it('turns a lactose label into the answer about milk, in an update and in a restored backup', async () => {
  const label = (person: string, ref: string, kind = 'label') =>
    sent(
      'exclusions',
      rowId('exclusions', { personId: person, kind, ref }),
      { person_id: person, kind, ref },
      [],
      ticked,
    );
  const ticked = stamp(Date.now() - 50_000);
  const checked = async (db: Db, device: Device) => {
    const found = (await pull(db, device)).rows;
    const person = (id: string) => found.find((r) => r.table === 'people' && r.row.id === id)!.row;
    expect(person(personA)).toMatchObject({ milk: 'none', milk_fine: null });
    expect(person(personA).stamps).toMatchObject({ milk: ticked });
    expect(person(personB)).toMatchObject({ milk: null, milk_fine: null });
    const left = found.filter((r) => r.table === 'exclusions').map((r) => `${r.row.kind} ${r.row.ref}`);
    expect(left.sort()).toEqual(['label gluten', 'recipe lactose']);

    // A label sent again by a phone is refused, and an answer given later wins.
    const again = await push(db, device, [label(personA, 'lactose')]);
    expect(codes(again)).toEqual(['23514']);
    const answer = sent('people', personA, { position: 1, milk: 'all', milk_fine: null }, ['milk']);
    const [changed] = (await push(db, device, [answer])).rows;
    expect(changed!.row).toMatchObject({ milk: 'all' });
  };

  const db = await create();
  try {
    await migrate(db, before);
    await createHousehold(db, ['person-a', 'person-b']);
    const device = (await signIn(db, 'person-a')).device;
    const gone = label(personB, 'lactose');
    gone.row.deleted = true;
    const items = [
      sent('people', personA, { position: 1, display_name: 'A' }, ['name']),
      sent('people', personB, { position: 2, display_name: 'B' }, ['name']),
      label(personA, 'lactose'),
      gone,
      label(personB, 'gluten'),
      label(personA, 'lactose', 'recipe'),
    ];
    expect((await push(db, device, items)).rejected).toEqual([]);
    const since = (await pull(db, device)).next;
    const backup = await db.dump();

    await migrate(db, (name) => !before(name));
    // The phones hear of it with their next pull.
    expect((await pull(db, device, since)).rows.map((r) => r.row.id)).toEqual([personA]);
    await checked(db, device);

    const restored = await backup.open();
    try {
      await migrate(restored, (name) => !before(name));
      await asOwner(restored, async () => {
        await restored.query('select private.after_restore()');
      });
      await checked(restored, (await signIn(restored, 'person-a')).device);
    } finally {
      await restored.close();
    }
  } finally {
    await db.close();
  }
}, 60_000);

// As an update finds a database of an earlier release.
it('leaves rows from before lactose-free with nothing answered', async () => {
  const db = await create();
  try {
    await migrate(db, before);
    await createHousehold(db, ['person-a']);
    const device = (await signIn(db, 'person-a')).device;
    const plan = newId();
    const items = [
      sent('people', personA, { position: 1, display_name: 'A' }, ['name']),
      sent('week_plans', plan, { week_start: '2027-01-03' }, []),
      sent('batches', newId(), { plan_id: plan, recipe_id: 'ash', scale: 1 }, ['what']),
      sent('household_items', newId(), { text: 'Foil' }, ['text']),
    ];
    expect((await push(db, device, items)).rejected).toEqual([]);

    await migrate(db, (name) => !before(name));
    const found = (await pull(db, device)).rows;
    const tables = new Map<string, Map<string, StoredRow>>();
    for (const { table, row } of found) {
      const name = table as TableName;
      const held = tables.get(name) ?? new Map<string, StoredRow>();
      tables.set(name, held.set(row.id, fromServer(row)));
    }
    const data = toSyncData(tables, { me: null, keepsWeight: true });
    expect(data.people[0]!.excludedLabels).toEqual([]);
    expect(data.people[0]).not.toHaveProperty('lactoseFree');
    expect(data.profiles[0]).not.toHaveProperty('milk');
    expect(data.plans[0]!.batches[0]).not.toHaveProperty('swaps');
    expect(data.householdItems[0]).not.toHaveProperty('madeOf');
    expect(found.find((r) => r.table === 'people')!.row).toMatchObject({ milk: null, milk_fine: null });
    // And an update of such a row goes through the checks of the new columns.
    const renamed = sent('people', personA, { position: 1, display_name: 'B' }, ['name']);
    expect((await push(db, device, [renamed])).rejected).toEqual([]);
  } finally {
    await db.close();
  }
}, 60_000);

describe('push and pull', () => {
  it.each(Object.entries(CASES))(
    '%s',
    async (_, check) => {
      await withWorld(check);
    },
    30_000,
  );

  it('keeps the later entry when a phone that is ahead tries again', async () => {
    await withWorld(async (w) => expect(await secondTry(w, moveBack)).toBe('Written second'));
  });

  // Why the phone has to move its stamps: the server gives a stamp from the
  // future the time it arrives, a new one with every try.
  it('loses it when the phone does not move its stamps before sending', async () => {
    await withWorld(async (w) => expect(await secondTry(w, (all) => [...all])).toBe('Written first'));
  });

  it('takes a call of 500 rows, the most a phone sends', async () => {
    await withWorld(async (w) => {
      const items = Array.from({ length: 500 }, () => sent('pots', newId(), { name: 'x' }, ['name']));
      const start = performance.now();
      const reply = await push(w.db, w.a, items);
      const taken = performance.now() - start;
      console.log(`500 rows pushed in ${Math.round(taken)} ms`);
      // Far more than it needs: it fails only if a push grows badly with its size.
      expect(taken).toBeLessThan(30_000);
      expect(reply.rejected).toEqual([]);
      expect(reply.rows).toHaveLength(500);
    });
  }, 120_000);

  it('notifies the household once, and only if something changed', async () => {
    await withWorld(async (w) => {
      const heard: string[] = [];
      await w.db.listen('caveshop', (payload) => heard.push(payload));
      const row = sent('pots', newId(), { name: 'One' }, ['name']);
      await push(w.db, w.a, [row, sent('pots', newId(), {}, [])]);
      await push(w.db, w.a, [row]);
      await heardBy();
      expect(heard).toEqual([`household:${w.home}`]);
    });
  });
});

const MERGE = 'private.merge_row()';
const CONTEXT = 'private.context(uuid,integer,uuid[])';
const PUSH = 'public.push(uuid,integer,json,uuid[])';

/** what, which check must fail, function, its text, the broken text */
const BROKEN: [string, (w: World) => Promise<void>, string, string, string][] = [
  [
    'stamps compared without their rank',
    ranks,
    MERGE,
    `coalesce(stamps ->> g, '') collate "C" > coalesce(old.stamps ->> g, '') collate "C"`,
    `coalesce(substr(stamps ->> g, 3), '') collate "C" > coalesce(substr(old.stamps ->> g, 3), '') collate "C"`,
  ],
  ['future stamps kept', wrongClocks, MERGE, 'now_ms + 120000', 'now_ms + 100000000000000'],
  [
    'a missing stamp refused',
    missingStamps,
    MERGE,
    "if v is null and g <> 'life' then continue; end if;",
    '',
  ],
  [
    'a missing old stamp never beaten',
    missingStamps,
    MERGE,
    `> coalesce(old.stamps ->> g, '') collate "C"`,
    `> coalesce(old.stamps ->> g, '9') collate "C"`,
  ],
  [
    'the body converted as one',
    oneBadRow,
    PUSH,
    'select value from json_array_elements(p_rows) loop',
    'select value::text::json from jsonb_array_elements(p_rows::jsonb) loop',
  ],
  ['no order of parents', parentsFirst, PUSH, 'order by r.position, ', 'order by '],
  [
    'an unknown epoch ignores a wipe',
    statuses,
    CONTEXT,
    'elsif p_epoch <> current_epoch and exists (',
    'elsif p_epoch in (select x.epoch from private.epochs x) and p_epoch <> current_epoch and exists (',
  ],
  ['unknown wipes ignored', statuses, CONTEXT, "status := 'wipeUnknown';", "status := 'ok';"],
];

describe('the checks fail against a broken version', () => {
  it.each(BROKEN)(
    '%s',
    async (_, check, fn, find, put) => {
      await withWorld(async (w) => {
        await breakFunction(w.db, fn, find, put);
        await expect(check(w)).rejects.toThrow();
      });
    },
    30_000,
  );
});

// Milk --------------------------------------------------------------------------

describe('the question about milk', () => {
  it('is asked only once apps from before are turned away', async () => {
    // lactose-free.md: they cook with ordinary food and keep the products that the pot was stored
    // with. The first number of an app that may go on writing then is 2.
    await withWorld(async ({ db }) => {
      const [meta] = await asOwner(db, () =>
        rows<{ min: number }>(db, 'select min_client as min from private.meta'),
      );
      expect(!MILK_CHOICE || (meta!.min >= 2 && CLIENT >= meta!.min)).toBe(true);
    });
  });
});
