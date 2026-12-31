// Request bodies: how long they may be, and how many are held at once. The service
// runs with a small heap, so that a few large or stalled requests must not fill it.
import type { IncomingMessage } from 'node:http';
import { Busy } from './password.ts';

export const SMALL_BODY = 16 * 1024;
export const LARGE_BODY = 2 * 1024 * 1024;

/**
 * Each value takes many times its length once parsed: a body may not hold more
 * commas and opening brackets than this, wherever they stand.
 */
const MOST_VALUES = 150_000;

/** At most `all` holders, and `each` for one of them; the next is turned away. */
export function room(all: number, each: number): (who: string) => () => void {
  const held = new Map<string, number>();
  let total = 0;
  return (who) => {
    const mine = held.get(who) ?? 0;
    if (total >= all || mine >= each) throw new Busy();
    total++;
    held.set(who, mine + 1);
    let taken = true;
    return () => {
      // Told of an end twice, it frees one place.
      if (!taken) return;
      taken = false;
      total--;
      const left = held.get(who)! - 1;
      if (left > 0) held.set(who, left);
      else held.delete(who);
    };
  };
}

/** The body, or null if it is longer than allowed. */
export function bodyOf(request: IncomingMessage, most: number): Promise<Buffer | null> {
  if (Number(request.headers['content-length']) > most) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    request.on('data', (part: Buffer) => {
      size += part.length;
      if (size <= most) parts.push(part);
      else {
        parts.length = 0;
        resolve(null);
      }
    });
    request.on('end', () => resolve(Buffer.concat(parts)));
    request.on('error', reject);
    // Cut off: nobody waits for an answer, but the place must be freed.
    request.on('close', () => reject(new Error('closed')));
  });
}

export function tooManyValues(body: Buffer): boolean {
  let values = 0;
  // ',' '[' '{'
  for (const byte of body) if (byte === 0x2c || byte === 0x5b || byte === 0x7b) values++;
  return values > MOST_VALUES;
}
