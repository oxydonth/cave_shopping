// "Delete all data", a wrong "I am …", and restored backups.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Image } from './db.ts';
import { asOwner, asService, keyOf, rows, signIn, type Device } from './harness.ts';
import {
  breakFunction,
  claim,
  contents,
  newId,
  own,
  personA,
  personB,
  prepare,
  pull,
  push,
  sent,
  setShare,
  world,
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
    if (!w.db.closed) await w.db.close();
  }
}

/** As the service does it: the try is counted first, then confirmed in the transaction that acts. */
async function withPassword(
  w: World,
  device: Device,
  name: string,
  statement: string,
  params: unknown[] = [],
  key = keyOf(name),
): Promise<unknown> {
  await asService(w.db, device, () => rows(w.db, 'select * from private.password_start()'));
  return asService(w.db, device, async () => {
    await rows(w.db, 'select private.password_confirm($1)', [key]);
    await w.db.exec('set local role authenticated');
    const [made] = await rows<{ r: unknown }>(w.db, statement, params);
    return made!.r;
  });
}

const wipe = (w: World, key?: Buffer) =>
  withPassword(w, w.a, 'person-a', 'select private.wipe_household() as r', [], key);

const settle = (w: World, device: Device, wipes: string[], keep: boolean) =>
  withPassword(w, device, 'person-a', 'select private.settle_wipe($1, $2) as r', [wipes, keep]);

const sizes = async (w: World, household: string) =>
  Object.values(await contents(w.db, household)).reduce((n, list) => n + list.length, 0);

const claimed = (w: World) =>
  rows<{ name: string; person_id: string | null; revoked: string | null }>(
    w.db,
    `select a.name, m.person_id, m.revoked from private.members m join private.accounts a on a.id = m.user_id
     order by a.name`,
  );

const listEpochs = async (w: World) => {
  const [made] = await asOwner(w.db, () => rows<{ r: unknown }>(w.db, 'select private.list_epochs() as r'));
  return JSON.stringify(made!.r);
};

const image = (w: World) => w.db.dump();

/** A copy brought back the way `caveshop restore` does it, and both phones signed in again. */
async function restore(copy: Image, old: string): Promise<World> {
  const db = await copy.open();
  await asOwner(db, async () => {
    await db.query('select private.after_restore($1)', [old]);
  });
  const a = (await signIn(db, 'person-a')).device;
  const b = (await signIn(db, 'person-b')).device;
  return { ...prepared, db, a, b };
}

const late = () => [sent('pots', newId(), { name: 'Entered offline' }, ['name'])];

// Wiping ------------------------------------------------------------------------

async function wipeNeedsThePassword(w: World): Promise<void> {
  const before = await sizes(w, w.home);
  const direct = () =>
    asService(w.db, w.a, async () => {
      await w.db.exec('set local role authenticated');
      await w.db.query('select private.wipe_household()');
    });
  await expect(direct()).rejects.toThrow('denied');
  await expect(wipe(w, keyOf('wrong'))).rejects.toThrow('denied');
  // A right password in an earlier transaction does not count.
  await asService(w.db, w.a, () => rows(w.db, 'select * from private.password_start()'));
  const [ok] = await asService(w.db, w.a, () =>
    rows<{ r: boolean }>(w.db, 'select private.password_confirm($1) as r', [keyOf('person-a')]),
  );
  expect(ok!.r).toBe(true);
  await expect(direct()).rejects.toThrow('denied');
  expect(await sizes(w, w.home)).toBe(before);
}

async function wipeEmptiesTheHousehold(w: World): Promise<void> {
  const epoch = (await pull(w.db, w.a)).epoch!;
  const others = await sizes(w, w.other);
  await own(w.db, `insert into private.offer_runs (household_id, chain) values ('${w.home}', 'shop-a')`);
  expect(await wipe(w)).toBe(true);
  expect(await sizes(w, w.home)).toBe(0);
  expect(await sizes(w, w.other)).toBe(others);
  expect((await claimed(w)).map((m) => [m.name, m.person_id !== null])).toEqual([
    ['person-a', false],
    ['person-b', false],
    ['person-c', true],
  ]);
  expect(await rows(w.db, 'select 1 from private.offer_runs')).toEqual([]);
  // A phone that was offline brings nothing back, also one that has lost its epoch.
  for (const known of [{ epoch }, { epoch: newId() }, { epoch: null }]) {
    expect((await push(w.db, w.b, late(), known)).status).toBe('reset');
  }
  expect(await sizes(w, w.home)).toBe(0);
  // Once it has heard of the wipe, a phone without an epoch may write again.
  const { wipes } = await pull(w.db, w.b);
  expect((await push(w.db, w.b, late(), { epoch: null, wipes })).status).toBe('ok');
}

// A wrong "I am …" ---------------------------------------------------------------

async function unclaimCorrects(w: World): Promise<void> {
  await setShare(w.db, w.a, 'weight_entries', true);
  await asOwner(w.db, async () => {
    const [made] = await rows<{ r: boolean }>(w.db, "select private.unclaim('person-a') as r");
    expect(made!.r).toBe(true);
  });
  const left = await contents(w.db, w.home);
  expect(left.weight_prefs).toEqual([]);
  expect(left.weight_goals).toEqual([]);
  expect(left.target_notes).toEqual([]);
  expect(left.weight_entries).toMatchObject([{ person_id: personB }]);
  expect(left.ratings).toHaveLength(1);
  const shares = left.person_shares as { table_name: string; person_id: string; shared: boolean }[];
  expect(shares.find((s) => s.person_id === personA && s.table_name === 'weight_entries')!.shared).toBe(
    false,
  );
  const reply = await pull(w.db, w.a);
  expect(reply).toMatchObject({ status: 'ok', person_id: null, revoked: personA });
  expect((await pull(w.db, w.b)).revoked).toBeNull();
  // Claiming that person again clears the note.
  expect(await claim(w.db, w.a, personA)).toBe(true);
  expect((await pull(w.db, w.a)).revoked).toBeNull();
}

// Restored backups -----------------------------------------------------------------

async function restoreEndsSharesAndSessions(w: World): Promise<void> {
  await setShare(w.db, w.a, 'weight_entries', true);
  const copy = await image(w);
  const db = await copy.open();
  try {
    await asOwner(db, async () => {
      await db.query('select private.after_restore()');
    });
    const restored = { ...w, db };
    expect(
      (await contents(db, w.home)).person_shares!.filter((s) => (s as { shared: boolean }).shared),
    ).toEqual([]);
    expect(await rows(db, 'select 1 from private.sessions')).toEqual([]);
    expect((await pull(db, w.a)).status).toBe('no_household');
    expect(await rows(db, 'select 1 from private.accounts where network_hash is not null')).toEqual([]);
    // A new machine has a new server key: the phones arrive under other network accounts.
    const a = await signIn(db, 'person-a', { network: keyOf('new network a'), confirm: false });
    expect(a.result).toBe('confirm');
    const again = await signIn(db, 'person-a', { network: keyOf('new network a') });
    expect(again.result).toBe('ok');
    expect((await pull(db, again.device)).status).toBe('ok');
    expect((await pull(restored.db, again.device)).person_id).toBe(personA);
  } finally {
    await db.close();
  }
}

/** Wipe once, restore an older copy, then an even older one, on the same machine. */
async function repeatedRestores(w: World): Promise<void> {
  const copyB = await image(w);
  await push(w.db, w.a, [sent('pots', newId(), { name: 'Between the copies' }, ['name'])]);
  const copyA = await image(w);
  await wipe(w);
  const known = await pull(w.db, w.a);
  const phone = { epoch: known.epoch!, wipes: known.wipes! };

  let epochs = await listEpochs(w);
  for (const copy of [copyA, copyB]) {
    const back = await restore(copy, epochs);
    try {
      const entry = late();
      expect((await push(back.db, back.a, entry, phone)).status).toBe('restored');
      // Sent again, as the phone does after `restored`.
      const reply = await push(back.db, back.a, entry, { epoch: null, wipes: phone.wipes });
      expect(reply).toMatchObject({ status: 'ok', rejected: [] });
      epochs = await listEpochs(back);
      const next = await pull(back.db, back.a);
      phone.epoch = next.epoch!;
      phone.wipes = next.wipes!;
    } finally {
      await back.db.close();
    }
  }
}

/** A copy from before the wipes, on a new machine that knows of none. */
async function newMachine(w: World, keep: boolean): Promise<void> {
  const epoch = (await pull(w.db, w.a)).epoch!;
  const copy = await image(w);
  const held = await sizes(w, w.home);
  await wipe(w);
  await claim(w.db, w.a, personA);
  await wipe(w);
  const wiped = await pull(w.db, w.a);
  expect(wiped.wipes).toHaveLength(2);
  const phone = { epoch: wiped.epoch!, wipes: wiped.wipes! };

  const back = await restore(copy, '[]');
  try {
    // Asked first: nothing is sent or taken before the answer.
    const asked = await push(back.db, back.a, late(), phone);
    expect(asked.status).toBe('wipeUnknown');
    expect((await pull(back.db, back.a, 0, phone)).rows).toBeUndefined();
    expect(await sizes(back, back.home)).toBe(held);

    await expect(
      asService(back.db, back.a, async () => {
        await back.db.exec('set local role authenticated');
        await back.db.query('select private.settle_wipe($1, $2)', [phone.wipes, keep]);
      }),
    ).rejects.toThrow('denied');
    expect(await settle(back, back.a, phone.wipes, keep)).toBe(true);
    expect(await settle(back, back.a, phone.wipes, keep)).toBe(false);
    expect((await sizes(back, back.home)) === 0).toBe(keep);
    expect((await claimed(back))[0]!.person_id === null).toBe(keep);
    // The phone that answered, and the other one, which is not asked again.
    expect((await push(back.db, back.a, late(), phone)).status).toBe('restored');
    expect((await push(back.db, back.b, late(), phone)).status).toBe('restored');
    // A phone that missed the wipes.
    expect((await push(back.db, back.b, late(), { epoch })).status).toBe(keep ? 'reset' : 'restored');
    // One that knows only the first of them was asked about both.
    expect((await pull(back.db, back.b, 0, { epoch, wipes: phone.wipes })).status).toBe('restored');
  } finally {
    await back.db.close();
  }
}

const CASES = {
  'wiping needs the password, in the same transaction': wipeNeedsThePassword,
  'wiping empties one household at once': wipeEmptiesTheHousehold,
  'a wrong claim is corrected': unclaimCorrects,
  'a restore ends shares, sessions and bindings': restoreEndsSharesAndSessions,
  'restored twice after a wipe, every entry arrives': repeatedRestores,
  'on a new machine "keep deleted" keeps it deleted': (w: World) => newMachine(w, true),
  'on a new machine the old data can be brought back': (w: World) => newMachine(w, false),
};

describe('wipes and restores', () => {
  it.each(Object.entries(CASES))(
    '%s',
    async (_, check) => {
      await withWorld(check);
    },
    60_000,
  );
});

const RESTORE = 'private.after_restore(jsonb)';

/** what, which check must fail, function, its text, the broken text */
const BROKEN: [string, keyof typeof CASES, string, string, string][] = [
  [
    'the password not checked',
    'wiping needs the password, in the same transaction',
    'private.password_confirmed()',
    'and confirmed_tx = pg_current_xact_id()',
    '',
  ],
  [
    'no epoch on a wipe',
    'wiping empties one household at once',
    'private.wipe_household()',
    "insert into private.epochs (household_id, kind) values (h, 'wiped');",
    '',
  ],
  [
    'a push without an epoch let through after a wipe',
    'wiping empties one household at once',
    'public.push(uuid,integer,json,uuid[])',
    "where w.value::uuid <> all (coalesce(array_remove(p_wipes, null), '{}'))",
    'where false',
  ],
  [
    'rows kept at a correction',
    'a wrong claim is corrected',
    'private.unclaim(text)',
    "read_by <> 'household'",
    'false',
  ],
  [
    'the correction not marked',
    'a wrong claim is corrected',
    'private.unclaim(text)',
    'revoked = m.person_id',
    'revoked = null',
  ],
  [
    'shares left on',
    'a restore ends shares, sessions and bindings',
    RESTORE,
    'update public.person_shares set shared = false where shared;',
    '',
  ],
  [
    'bindings left',
    'a restore ends shares, sessions and bindings',
    RESTORE,
    'update private.accounts set network_hash = null;',
    '',
  ],
  [
    'epochs not carried over',
    'restored twice after a wipe, every entry arrives',
    RESTORE,
    'join private.households h on h.id',
    'join private.households h on false and h.id',
  ],
  [
    'only the last wipe settled',
    'on a new machine "keep deleted" keeps it deleted',
    'private.settle_wipe(uuid[],boolean)',
    'from unnest(p_wipes) with ordinality u(w, i)',
    'from unnest(p_wipes[cardinality(p_wipes):]) with ordinality u(w, i)',
  ],
];

describe('the checks fail against a broken version', () => {
  it.each(BROKEN)(
    '%s',
    async (_, check, fn, find, put) => {
      await withWorld(async (w) => {
        await breakFunction(w.db, fn, find, put);
        await expect(CASES[check](w)).rejects.toThrow();
      });
    },
    60_000,
  );
});
