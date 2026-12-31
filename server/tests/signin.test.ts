// The sign-in functions of the database: the count, the pause, one phone per
// account, and sessions. The service's own tests come with the service.
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  asOwner,
  asService,
  keyOf,
  networkOf,
  newToken,
  rows,
  sha256,
  signIn,
  type Device,
} from './harness.ts';
import { breakFunction, prepare, pull, world, type Prepared, type World } from './world.ts';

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

const start = (db: PGlite, name: string, network = networkOf(name)) =>
  asService(db, null, async () => {
    const [made] = await rows<{ wait_s: number; salt: Uint8Array | null }>(
      db,
      'select * from private.signin_start($1, $2)',
      [name, network],
    );
    return made!;
  });

const finish = (db: PGlite, name: string, key: Buffer, network = networkOf(name)) =>
  asService(db, null, async () => {
    const [made] = await rows<{ r: string }>(
      db,
      'select private.signin_finish($1, $2, $3, $4, null, true) as r',
      [name, network, key, newToken()],
    );
    return made!.r;
  });

const service = <T>(db: PGlite, device: Device, statement: string, params: unknown[] = []) =>
  asService(db, device, () => rows<T>(db, statement, params));

const status = async (db: PGlite, device: Device) => (await pull(db, device)).status;

// The count and the pause --------------------------------------------------------

async function pauses(w: World): Promise<void> {
  const wrong = keyOf('wrong');
  for (let i = 0; i < 5; i++) expect((await signIn(w.db, 'person-a', { key: wrong })).result).toBe('wrong');
  const sixth = await signIn(w.db, 'person-a');
  expect(sixth.wait).toBeGreaterThan(800);
  expect(sixth.wait).toBeLessThanOrEqual(900);
  // The same count at the other places that ask for the password.
  const [again] = await service<{ wait_s: number }>(w.db, w.a, 'select * from private.password_start()');
  expect(again!.wait_s).toBeGreaterThan(0);
  // Another phone, and the other person, are not paused.
  expect((await signIn(w.db, 'person-a', { network: networkOf('person-c') })).wait).toBe(0);
  expect((await signIn(w.db, 'person-b')).result).toBe('ok');
  // It ends by itself, and success clears the count.
  await w.db.query("update private.attempts set blocked_until = now() - interval '1 second'");
  expect((await signIn(w.db, 'person-a')).result).toBe('ok');
  expect(
    await rows(w.db, 'select 1 from private.attempts where network_hash = $1', [networkOf('person-a')]),
  ).toEqual([]);
}

async function oneComparisonPerTry(w: World): Promise<void> {
  const tries = [];
  for (let i = 0; i < 12; i++) tries.push(await start(w.db, 'person-a'));
  expect(tries.filter((t) => t.wait_s === 0)).toHaveLength(5);
  // Twelve guesses sent at once: five are compared, the right password comes too late.
  for (let i = 0; i < 5; i++) expect(await finish(w.db, 'person-a', keyOf('wrong'))).toBe('wrong');
  expect(await finish(w.db, 'person-a', keyOf('person-a'))).toBe('wrong');
}

async function nothingWithoutATry(w: World): Promise<void> {
  expect(await finish(w.db, 'person-a', keyOf('person-a'))).toBe('wrong');
  const unknown = await start(w.db, 'nobody');
  expect(unknown).toEqual({ wait_s: 0, salt: null });
  expect(await finish(w.db, 'nobody', keyOf('nobody'))).toBe('wrong');
  expect((await start(w.db, 'person-a')).salt).not.toBeNull();
  expect(await finish(w.db, 'person-a', keyOf('person-a'))).toBe('ok');
}

// One phone for one account -------------------------------------------------------

async function onePhone(w: World): Promise<void> {
  const elsewhere = { network: networkOf('person-b') };
  expect((await signIn(w.db, 'person-a', { ...elsewhere, key: keyOf('wrong') })).result).toBe('wrong');
  expect((await signIn(w.db, 'person-a', elsewhere)).result).toBe('other_phone');
  await asOwner(w.db, async () => {
    await w.db.query('select private.reset_account($1, $2, $3)', [
      'person-a',
      sha256('salt'),
      sha256(keyOf('new')),
    ]);
  });
  expect(await status(w.db, w.a)).toBe('no_household');
  // The other person's phone is taken, a free one is asked first.
  expect((await signIn(w.db, 'person-a', { ...elsewhere, key: keyOf('new') })).result).toBe('other_phone');
  const free = { network: keyOf('a new phone'), key: keyOf('new') };
  const asked = await signIn(w.db, 'person-a', { ...free, confirm: false });
  expect(asked.result).toBe('confirm');
  expect(await status(w.db, asked.device)).toBe('no_household');
  const bound = await signIn(w.db, 'person-a', free);
  expect(bound.result).toBe('ok');
  expect(await status(w.db, bound.device)).toBe('ok');
  expect((await signIn(w.db, 'person-a', { key: keyOf('new') })).result).toBe('other_phone');
}

// Sessions ----------------------------------------------------------------------

async function sessions(w: World): Promise<void> {
  const next = await signIn(w.db, 'person-a', { old: w.a.token });
  expect(await status(w.db, w.a)).toBe('no_household');
  expect(await status(w.db, next.device)).toBe('ok');
  const made = [next.device];
  for (let i = 0; i < 10; i++) {
    await w.db.query("update private.sessions set created_at = created_at - interval '1 minute'");
    made.push((await signIn(w.db, 'person-a')).device);
  }
  const [count] = await rows<{ n: number }>(
    w.db,
    "select count(*)::int as n from private.sessions s join private.accounts a on a.id = s.user_id where a.name = 'person-a'",
  );
  expect(count!.n).toBe(10);
  expect(await status(w.db, made[0]!)).toBe('no_household');
  expect(await status(w.db, made.at(-1)!)).toBe('ok');

  await service(w.db, made.at(-1)!, 'select private.signout()');
  expect(await status(w.db, made.at(-1)!)).toBe('no_household');
  expect(await status(w.db, made.at(-2)!)).toBe('ok');
  expect(await status(w.db, w.b)).toBe('ok');
}

async function renewal(w: World): Promise<void> {
  const info = async () => {
    const [made] = await service<{ name: string; renewed: boolean; household_id: string }>(
      w.db,
      w.a,
      'select * from private.session_info()',
    );
    return made;
  };
  expect(await info()).toMatchObject({ name: 'person-a', renewed: false, household_id: w.home });
  await w.db.query(
    "update private.sessions set last_used = now() - interval '2 days', expires_at = now() + interval '1 day'",
  );
  expect((await info())!.renewed).toBe(true);
  const [left] = await rows<{ days: number }>(
    w.db,
    'select extract(day from expires_at - now())::int as days from private.sessions where token_hash = $1',
    [w.a.token],
  );
  expect(left!.days).toBeGreaterThanOrEqual(179);
  const [none] = await service(
    w.db,
    { token: newToken(), network: w.a.network },
    'select * from private.session_info()',
  );
  expect(none).toBeUndefined();
}

async function passwordChange(w: World): Promise<void> {
  const second = (await signIn(w.db, 'person-a')).device;
  const change = async (current: Buffer, token: Buffer) => {
    await service(w.db, w.a, 'select * from private.password_start()');
    const [made] = await service<{ r: boolean }>(
      w.db,
      w.a,
      'select private.password_change($1, $2, $3, $4) as r',
      [current, sha256('salt'), sha256(keyOf('next')), token],
    );
    return made!.r;
  };
  const token = newToken();
  expect(await change(keyOf('wrong'), token)).toBe(false);
  expect(await status(w.db, second)).toBe('ok');
  expect(await change(keyOf('person-a'), token)).toBe(true);
  expect(await status(w.db, w.a)).toBe('no_household');
  expect(await status(w.db, second)).toBe('no_household');
  expect(await status(w.db, { token, network: w.a.network })).toBe('ok');
  expect((await signIn(w.db, 'person-a')).result).toBe('wrong');
  expect((await signIn(w.db, 'person-a', { key: keyOf('next') })).result).toBe('ok');
}

const CASES = {
  'five failures, then a pause': pauses,
  'one comparison for each counted try': oneComparisonPerTry,
  'nothing is compared without a counted try': nothingWithoutATry,
  'one phone for one account': onePhone,
  'sessions end and are limited': sessions,
  'a session is renewed once a day': renewal,
  'a password change ends every session': passwordChange,
};

describe('signing in', () => {
  it.each(Object.entries(CASES))(
    '%s',
    async (_, check) => {
      await withWorld(check);
    },
    30_000,
  );
});

const BEGIN = 'private.attempt_begin(text,bytea)';
const CHECK = 'private.check_key(uuid,text,bytea,bytea)';
const FINISH = 'private.signin_finish(text,bytea,bytea,bytea,bytea,boolean)';

/** what, which check must fail, function, its text, the broken text */
const BROKEN: [string, keyof typeof CASES, string, string, string][] = [
  ['never paused', 'five failures, then a pause', BEGIN, 'a.failures >= 5', 'a.failures >= 500'],
  ['unlimited comparisons', 'one comparison for each counted try', CHECK, 'and open > 0', ''],
  [
    'the phone not checked',
    'one phone for one account',
    FINISH,
    'a.network_hash is distinct from p_network and (',
    'false and (',
  ],
  ['no confirmation', 'one phone for one account', FINISH, 'not coalesce(p_confirm, false)', 'false'],
  ['the old session kept', 'sessions end and are limited', FINISH, 'token_hash = p_old_hash or', ''],
  [
    'sessions survive a password change',
    'a password change ends every session',
    'private.password_change(bytea,bytea,bytea,bytea)',
    'delete from private.sessions where user_id = me;',
    '',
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
    30_000,
  );

  it('counted per name only', async () => {
    await withWorld(async (w) => {
      await breakFunction(w.db, BEGIN, 'values (hashed, p_network,', "values (hashed, sha256('x'),");
      await breakFunction(w.db, CHECK, 'and network_hash = p_network and open > 0', 'and open > 0');
      await breakFunction(w.db, BEGIN, 'and network_hash = p_network;', ';');
      await expect(pauses(w)).rejects.toThrow();
    });
  });
});
