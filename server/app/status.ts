// What the server's watch script writes down (WP-16): free space and notices.
import { readFileSync } from 'node:fs';

export interface Notice {
  code: string;
  since: string;
}

export interface Status {
  /** Too little room to take entries. */
  full: boolean;
  notices: Notice[];
}

const CODES = new Set([
  'backupCloudOld',
  'backupStickOld',
  'restoreTestOld',
  'dataShrunk',
  'spaceLow',
  'updateOld',
  'certificateOld',
  'statusOld',
]);

const FULL_BELOW = 1024 ** 3;
const OLD_AFTER = 15 * 60_000;

const timeOf = (value: unknown): number => (typeof value === 'string' ? Date.parse(value) : NaN);
// A point in time, not a day.
const written = (ms: number): string => new Date(ms).toJSON();

/** Reads the file at most every 30 seconds. */
export function statusReader(file: string | undefined, now: () => number = Date.now): () => Status {
  const started = now();
  let readAt = -Infinity;
  let last: Status;

  function look(): Status {
    let at = NaN;
    let found: { freeBytes?: unknown; notices?: unknown } = {};
    try {
      found = JSON.parse(readFileSync(file!, 'utf8')) as typeof found;
      at = timeOf((found as { at?: unknown }).at);
    } catch {
      // Missing or unreadable.
    }
    // Then nothing is known: nothing is blocked, and no other notice is given.
    if (Number.isNaN(at) || now() - at > OLD_AFTER) {
      return {
        full: false,
        notices: [{ code: 'statusOld', since: written(Number.isNaN(at) ? started : at) }],
      };
    }
    const notices = new Map<string, Notice>();
    for (const notice of Array.isArray(found.notices) ? (found.notices as unknown[]) : []) {
      const { code, since } = (notice ?? {}) as { code?: unknown; since?: unknown };
      if (typeof code !== 'string' || !CODES.has(code)) continue;
      const time = timeOf(since);
      notices.set(code, { code, since: written(Number.isNaN(time) ? at : time) });
    }
    return {
      full: typeof found.freeBytes === 'number' && found.freeBytes < FULL_BELOW,
      notices: [...notices.values()],
    };
  }

  return () => {
    if (now() - readAt >= 30_000) {
      readAt = now();
      last = look();
    }
    return last;
  };
}
