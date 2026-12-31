// What each route of /api/ does. The checks that all of them share are done before,
// in service.ts. Errors are thrown as they come; service.ts turns them into codes.
import { createHash, randomBytes } from 'node:crypto';
import type { Query } from './database.ts';
import { nameOf, newPasswordOf, SALT_BYTES, type Derive, type Place } from './password.ts';
import type { Notice } from './status.ts';

export interface Session {
  name: string;
  personId: string | null;
}

export interface Call {
  /** The JSON object that was sent; empty for GET, and once its fields are taken. */
  body: object;
  /** The network account, hashed with the server's key. */
  network: Buffer;
  /** SHA-256 of the cookie's number. */
  token: Buffer | null;
  session: Session | null;
  /** One transaction that carries this request's session and network account. */
  run<T>(fn: (query: Query) => Promise<T>): Promise<T>;
  /** As `run`, several times on one connection; see `Database.keep`. */
  keep<T>(fn: (run: Call['run']) => Promise<T>): Promise<T>;
  /** A place among those whose password is being tried; see `hashPlaces`. */
  place(): Place;
  notices(): Notice[];
}

export interface Answer {
  body: object;
  /** A new session number for the cookie; null: none is sent, also no renewal. */
  cookie?: Buffer | null;
}

export type Handler = (call: Call) => Promise<Answer>;

/** A request that is not one; answered with its code and nothing else. */
export class Refused extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const sha256 = (value: Buffer): Buffer => createHash('sha256').update(value).digest();

/** A field of a body, or a refusal of the whole request. */
type Check<T> = (value: unknown) => T;

function must(fine: boolean): void {
  if (!fine) throw new Refused(400, 'request');
}

const text =
  (max: number): Check<string> =>
  (value) => {
    must(typeof value === 'string' && value.length <= max);
    return value as string;
  };
const flag: Check<boolean> = (value) => {
  must(typeof value === 'boolean');
  return value as boolean;
};
const count: Check<number> = (value) => {
  must(Number.isSafeInteger(value) && (value as number) >= 0);
  return value as number;
};
const id: Check<string> = (value) => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  must(uuid.test(text(36)(value)));
  return value as string;
};
const list =
  <T>(item: Check<T>, max = Infinity): Check<T[]> =>
  (value) => {
    must(Array.isArray(value) && value.length <= max);
    return (value as unknown[]).map(item);
  };

/** The named fields of a body; what else it holds is not looked at. */
function read<S extends Record<string, Check<unknown>>>(
  body: object,
  shape: S,
): { [K in keyof S]: ReturnType<S[K]> } {
  const found = Object.entries(shape).map(([name, check]) => [
    name,
    check((body as Record<string, unknown>)[name]),
  ]);
  return Object.fromEntries(found) as { [K in keyof S]: ReturnType<S[K]> };
}

/** The named fields of the request, after which the rest of it is let go. */
function take<S extends Record<string, Check<unknown>>>(call: Call, shape: S) {
  const found = read(call.body, shape);
  call.body = {};
  return found;
}

/**
 * Runs `fn`, which counts a try and compares a password: with a place to hash in,
 * taken first, and one connection, so that a counted try is also compared.
 */
async function trying(
  call: Call,
  fn: (derive: Derive, run: Call['run']) => Promise<Answer>,
): Promise<Answer> {
  const place = call.place();
  try {
    return await place.turn((derive) => call.keep((run) => fn(derive, run)));
  } finally {
    place.release();
  }
}

const orNull =
  <T>(check: Check<T>): Check<T | null> =>
  (value) =>
    value === null ? null : check(value);

/** As many as the database takes in one call. */
const MAX_ROWS = 4 * 500;
const password = text(1000);
const wipes = list(id, 1000);

/** Calls the functions that only the signed-in person's rights reach. */
const asPerson = <R>(call: Call, statement: string, params: unknown[]): Promise<R> =>
  call.run(async (query) => {
    await query('set local role authenticated');
    const [made] = await query<{ r: R }>(statement, params);
    return made!.r;
  });

export const signIn: Handler = async (call) => {
  const body = take(call, {
    name: text(400),
    password,
    confirm: (value) => value !== undefined && flag(value),
  });
  const name = nameOf(body.name);
  if (name === null) throw new Refused(400, 'request');
  return trying(call, async (derive, run) => {
    // The try is counted before anything is compared.
    const [start] = await run((query) =>
      query<{ wait_s: number; salt: Uint8Array | null }>('select * from private.signin_start($1, $2)', [
        name,
        call.network,
      ]),
    );
    if (start!.wait_s) return { body: { result: 'wait', waitSeconds: start!.wait_s } };
    // An unknown name costs the same.
    const key = await derive(body.password, start!.salt ?? randomBytes(SALT_BYTES));
    const token = randomBytes(32);
    const [finish] = await run((query) =>
      query<{ r: string }>('select private.signin_finish($1, $2, $3, $4, $5, $6) as r', [
        name,
        call.network,
        key,
        sha256(token),
        call.token,
        body.confirm,
      ]),
    );
    const result = { ok: 'ok', wrong: 'wrong', confirm: 'confirmPhone', other_phone: 'otherPhone' }[
      finish!.r
    ];
    return { body: { result }, ...(result === 'ok' ? { cookie: token } : {}) };
  });
};

export const signOut: Handler = async (call) => {
  await call.run((query) => query('select private.signout()'));
  // The cookie, dead now, stays with the phone: a reply that arrives late would
  // otherwise take away the one of a sign-in after it.
  return { body: { result: 'ok' }, cookie: null };
};

/** Counts the try and hashes the password; a pause is the answer instead. */
async function typed(run: Call['run'], derive: Derive, current: string): Promise<Buffer | Answer> {
  const [start] = await run((query) =>
    query<{ wait_s: number; salt: Uint8Array | null }>('select * from private.password_start()'),
  );
  if (!start) throw new Refused(401, 'signed_out');
  if (start.wait_s) return { body: { result: 'wait', waitSeconds: start.wait_s } };
  return derive(current, start.salt!);
}

export const changePassword: Handler = async (call) => {
  const body = take(call, { current: password, next: password });
  const next = newPasswordOf(body.next);
  if (next === null) throw new Refused(400, 'request');
  return trying(call, async (derive, run) => {
    const key = await typed(run, derive, body.current);
    if (!Buffer.isBuffer(key)) return key;
    const salt = randomBytes(SALT_BYTES);
    const nextKey = await derive(next, salt);
    const token = randomBytes(32);
    const [made] = await run((query) =>
      query<{ r: boolean }>('select private.password_change($1, $2, $3, $4) as r', [
        key,
        salt,
        sha256(nextKey),
        sha256(token),
      ]),
    );
    return made!.r ? { body: { result: 'ok' }, cookie: token } : { body: { result: 'wrong' } };
  });
};

/** Confirms the password and does `statement` in the same transaction. */
function confirmed(call: Call, current: string, statement: string, params: unknown[]): Promise<Answer> {
  return trying(call, async (derive, run) => {
    const key = await typed(run, derive, current);
    if (!Buffer.isBuffer(key)) return key;
    const result = await run(async (query) => {
      const [right] = await query<{ r: boolean }>('select private.password_confirm($1) as r', [key]);
      if (!right!.r) return 'wrong';
      await query('set local role authenticated');
      const [made] = await query<{ r: boolean }>(statement, params);
      return made!.r ? 'ok' : 'nothing';
    });
    return { body: { result } };
  });
}

export const wipe: Handler = async (call) => {
  const body = take(call, { password });
  return confirmed(call, body.password, 'select private.wipe_household() as r', []);
};

export const settleWipe: Handler = async (call) => {
  const body = take(call, { password, wipes: list(id, 100), keepDeleted: flag });
  return confirmed(call, body.password, 'select private.settle_wipe($1, $2) as r', [
    body.wipes,
    body.keepDeleted,
  ]);
};

export const me: Handler = async (call) => ({
  body: { name: call.session!.name, personId: call.session!.personId, notices: call.notices() },
});

export const claim: Handler = async (call) => {
  const body = take(call, { personId: id });
  return {
    body: { claimed: await asPerson<boolean>(call, 'select private.claim_person($1) as r', [body.personId]) },
  };
};

export const share: Handler = async (call) => {
  const body = take(call, { table: text(60), on: flag });
  return {
    body: {
      done: await asPerson<boolean>(call, 'select private.set_share($1, $2) as r', [body.table, body.on]),
    },
  };
};

export const pull: Handler = async (call) => {
  const body = take(call, { since: count, epoch: orNull(id), client: count, wipes });
  return {
    body: await asPerson<object>(call, 'select public.pull($1, $2, $3, $4) as r', [
      body.since,
      body.epoch,
      body.client,
      body.wipes,
    ]),
  };
};

export const push: Handler = async (call) => {
  const body = take(call, { epoch: orNull(id), client: count, rows: list((row) => row, MAX_ROWS), wipes });
  // Written out again for the database, which takes each row on its own. What it
  // cannot store, a NUL or half a character, stays written as it was.
  return {
    body: await asPerson<object>(call, 'select public.push($1, $2, $3, $4) as r', [
      body.epoch,
      body.client,
      JSON.stringify(body.rows),
      body.wipes,
    ]),
  };
};
