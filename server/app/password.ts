// Sign-in names and passwords. The service hashes with scrypt; the database keeps
// SHA-256 of the result and compares it itself.
import { scrypt } from 'node:crypto';

export const SALT_BYTES = 16;

/** A sign-in name as it is stored and looked up; null if it cannot be one. */
export function nameOf(text: string): string | null {
  const name = text.normalize('NFKC').trim();
  return name !== '' && [...name].length <= 100 && !/\p{C}/u.test(name) ? name : null;
}

/** A password that may be set: 12 to 200 characters. */
export function newPasswordOf(text: string): string | null {
  const password = text.normalize('NFKC');
  const length = [...password].length;
  return length >= 12 && length <= 200 ? password : null;
}

export type Derive = (password: string, salt: Uint8Array) => Promise<Buffer>;

export const scryptKey: Derive = (password, salt) =>
  new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 14, r: 8, p: 5 }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });

export class Busy extends Error {}

export interface Place {
  /** Runs `fn` when no other place is at it. */
  turn<T>(fn: (derive: Derive) => Promise<T>): Promise<T>;
  release(): void;
}

/** Takes a place for `who`, or throws `Busy`. */
export type Places = (who: string) => Place;

/**
 * One password at a time and four waiting. A place is taken before a try is
 * counted, so that being turned away costs nothing, and nobody holds two. The
 * whole try is one turn: only one at a time holds a database connection for it.
 */
export function hashPlaces(derive: Derive = scryptKey): Places {
  let last: Promise<unknown> = Promise.resolve();
  const held = new Set<string>();
  return (who) => {
    if (held.has(who) || held.size >= 5) throw new Busy();
    held.add(who);
    return {
      turn(fn) {
        const mine = last.then(() => fn(derive));
        last = mine.catch(() => {});
        return mine;
      },
      release: () => void held.delete(who),
    };
  };
}
