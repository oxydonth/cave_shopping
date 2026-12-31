// What only the server's owner may do. The database functions have no grants: they
// run as caveshop_owner.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { Database } from '../app/database.ts';
import { nameOf, SALT_BYTES, scryptKey, type Derive } from '../app/password.ts';

// Without the letters and digits that look alike.
const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';

/** A first password, which its person changes in the app. */
export const throwaway = (): string =>
  Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''),
  ).join('-');

async function stored(password: string, derive: Derive): Promise<{ salt: Buffer; hash: Buffer }> {
  const salt = randomBytes(SALT_BYTES);
  return {
    salt,
    hash: createHash('sha256')
      .update(await derive(password, salt))
      .digest(),
  };
}

/** A new household with one account per name; returns each first password. */
export async function createAccounts(
  database: Database,
  names: string[],
  derive: Derive = scryptKey,
): Promise<{ name: string; password: string }[]> {
  const found = names.map((typed) => nameOf(typed));
  if (found.some((name) => name === null) || new Set(found).size !== found.length) {
    throw new Error('Two different names are needed.');
  }
  const made = (found as string[]).map((name) => ({ name, password: throwaway() }));
  const kept: { salt: Buffer; hash: Buffer }[] = [];
  for (const { password } of made) kept.push(await stored(password, derive));
  await database.transaction((query) =>
    query('select private.create_household($1, $2::bytea[], $3::bytea[])', [
      made.map((m) => m.name),
      kept.map((k) => k.salt),
      kept.map((k) => k.hash),
    ]),
  );
  return made;
}

/** A new first password; ends the sessions and the phone's binding. Null: no such name. */
export async function resetAccount(
  database: Database,
  typed: string,
  derive: Derive = scryptKey,
): Promise<string | null> {
  const password = throwaway();
  const { salt, hash } = await stored(password, derive);
  const [made] = await database.transaction((query) =>
    query<{ r: boolean }>('select private.reset_account($1, $2, $3) as r', [nameOf(typed), salt, hash]),
  );
  return made!.r ? password : null;
}

/** Takes back a wrong "I am …". False: nothing to take back. */
export async function unclaim(database: Database, typed: string): Promise<boolean> {
  const [made] = await database.transaction((query) =>
    query<{ r: boolean }>('select private.unclaim($1) as r', [nameOf(typed)]),
  );
  return made!.r;
}
