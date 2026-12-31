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

/** One hash at a time and four waiting; the next one is turned away. */
export function queued(derive: Derive = scryptKey): Derive {
  let last: Promise<unknown> = Promise.resolve();
  let pending = 0;
  return async (password, salt) => {
    if (pending >= 5) throw new Busy();
    pending++;
    const turn = last.then(() => derive(password, salt));
    last = turn.catch(() => {});
    try {
      return await turn;
    } finally {
      pending--;
    }
  };
}
