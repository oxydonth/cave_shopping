// An edit stamp: `<rank>-<13-digit ms>-<4-digit counter>-<8 hex device>`, compared
// as plain text, so a higher rank wins and, within a rank, the later time.

/** 0: written by the app itself. 1: a person's change. 2: "Cooked". */
export type Rank = 0 | 1 | 2;

export const STAMP = /^([0-2])-([0-9]{13})-([0-9]{4})-([0-9a-f]{8})$/;

export function makeStamp(rank: Rank, ms: number, device: string, counter = 0): string {
  return `${rank}-${String(ms).padStart(13, '0')}-${String(counter).padStart(4, '0')}-${device}`;
}

export interface Stamp {
  rank: Rank;
  ms: number;
  counter: number;
  device: string;
}

export function parseStamp(text: unknown): Stamp | null {
  const match = typeof text === 'string' ? STAMP.exec(text) : null;
  if (!match) return null;
  return {
    rank: Number(match[1]) as Rank,
    ms: Number(match[2]),
    counter: Number(match[3]),
    device: match[4]!,
  };
}

/** Whether `a` wins over `b`. A missing stamp counts as the lowest. */
export function newer(a: string | undefined, b: string | undefined): boolean {
  return (a ?? '') > (b ?? '');
}

export function rankOf(stamp: string | undefined): Rank {
  return parseStamp(stamp)?.rank ?? 0;
}

/** The lowest stamp a device can give: fields of a new stock lot get it. */
export function zeroStamp(device: string): string {
  return makeStamp(0, 0, device);
}

/** 8 hex digits that tell this phone's stamps from the other's. */
export function newDevice(): string {
  return crypto.randomUUID().slice(0, 8);
}

/**
 * The phone's logical time: the clock, corrected by what the server says it is,
 * and never behind a stamp this phone has seen.
 */
export interface Clock {
  readonly device: string;
  /** The time for the next change. */
  tick(): number;
  see(stamps: Readonly<Record<string, string>>): void;
  /**
   * From `server_now` of a reply. A time seen that is ahead of it is forgotten:
   * after a wrong clock was set right, stamps must not stay ahead.
   */
  correct(serverNow: number): void;
}

export function createClock(device: string, now: () => number = Date.now): Clock {
  let correction = 0;
  let seen = 0;
  return {
    device,
    tick() {
      seen = Math.max(now() + correction, seen + 1);
      return seen;
    },
    see(stamps) {
      for (const stamp of Object.values(stamps)) seen = Math.max(seen, parseStamp(stamp)?.ms ?? 0);
    },
    correct(serverNow) {
      correction = serverNow - now();
      seen = Math.min(seen, serverNow);
    },
  };
}

/** The server changes a stamp that is further ahead of its time than this. */
export const AHEAD_MS = 120_000;

/**
 * For the unsent rows, before a push: if stamps are so far ahead that the server
 * would change them, they are moved back by the same amount, the latest to
 * `serverNow`. Store the result before sending it. The server gives such a stamp
 * the time it arrives, so a second try of a lost reply would otherwise beat what
 * the other phone wrote in between. Rows without such a stamp are returned as
 * they are.
 */
export function moveBack<R extends { stamps: Readonly<Record<string, string>> }>(
  rows: readonly R[],
  serverNow: number,
): R[] {
  const tooFar = (stamp: string) => (parseStamp(stamp)?.ms ?? 0) > serverNow + AHEAD_MS;
  let latest = serverNow;
  for (const row of rows) {
    for (const stamp of Object.values(row.stamps)) {
      if (tooFar(stamp)) latest = Math.max(latest, parseStamp(stamp)!.ms);
    }
  }
  const by = latest - serverNow;
  return rows.map((row) => {
    if (!Object.values(row.stamps).some(tooFar)) return row;
    const stamps = Object.fromEntries(
      Object.entries(row.stamps).map(([group, stamp]) => {
        if (!tooFar(stamp)) return [group, stamp];
        const { rank, ms, counter, device } = parseStamp(stamp)!;
        return [group, makeStamp(rank, ms - by, device, counter)];
      }),
    );
    return { ...row, stamps };
  });
}
