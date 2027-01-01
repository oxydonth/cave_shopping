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

/**
 * The stamp of what the app works out from a value and writes beside it (`Tx.follow`): the same
 * time, counted one on. So it beats that value and nothing that was changed since, and it can be
 * told from a change of somebody (`isFollowOf`).
 */
export function followStamp(before: string | undefined, device: string): string {
  const { rank, ms, counter } = parseStamp(before) ?? { rank: 0 as const, ms: 0, counter: 0 };
  return counter < 9999 ? makeStamp(rank, ms, device, counter + 1) : makeStamp(rank, ms + 1, device);
}

/** Whether `now` is only what the app worked out from the value that `then` stamps. */
export function isFollowOf(now: string | undefined, then: string | undefined): boolean {
  const a = parseStamp(now);
  const b = parseStamp(then);
  return !!a && !!b && a.rank === b.rank && a.ms === b.ms && a.counter > b.counter;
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
   * From now on the time is the phone's plus `correction`. A time seen that is
   * ahead of that is forgotten: after a wrong clock was set right, stamps must
   * not stay ahead.
   */
  correct(correction: number): void;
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
    correct(to) {
      correction = to;
      seen = Math.min(seen, now() + to);
    },
  };
}

/**
 * The server read its clock, `serverNow`, at some moment between a request
 * leaving and its reply arriving: at `received` by the phone's clock, `took`
 * later. So what the phone's clock lacks lies between `serverNow - received` and
 * `took` more than that. A correction that fits is kept, as a reply that was long
 * on its way says little; else it goes to the nearer end.
 */
export function correctionFrom(held: number, serverNow: number, received: number, took: number): number {
  const least = serverNow - received;
  return Math.min(Math.max(held, least), least + took);
}

/** The server changes a stamp that is further ahead of its time than this. */
export const AHEAD_MS = 120_000;

/**
 * For the unsent rows, before a push: if a stamp is so far ahead that the server
 * would change it, the latest goes to `serverNow + AHEAD_MS`, the last time the
 * server leaves alone, and every other stays below the one after it, moved no
 * further than that takes. So their order stays, and a change still beats what it
 * changed, which the server accepted earlier and therefore from before that time.
 * Store the result before sending it. The server gives a far stamp the time it
 * arrives, so a second try of a lost reply would otherwise beat what the other
 * phone wrote in between. Rows that keep all their stamps are returned as they
 * are.
 */
export function moveBack<R extends { stamps: Readonly<Record<string, string>> }>(
  rows: readonly R[],
  serverNow: number,
): R[] {
  const limit = serverNow + AHEAD_MS;
  const msOf = (stamp: string) => parseStamp(stamp)?.ms ?? 0;
  const times = [...new Set(rows.flatMap((row) => Object.values(row.stamps).map(msOf)))];
  if (!times.some((ms) => ms > limit)) return [...rows];
  const moved = new Map<number, number>();
  let below = limit + 1;
  for (const ms of times.sort((a, b) => b - a)) {
    below = Math.min(ms, below - 1);
    if (below !== ms) moved.set(ms, below);
  }
  return rows.map((row) => {
    if (!Object.values(row.stamps).some((stamp) => moved.has(msOf(stamp)))) return row;
    const stamps = Object.fromEntries(
      Object.entries(row.stamps).map(([group, stamp]) => {
        const to = moved.get(msOf(stamp));
        if (to === undefined) return [group, stamp];
        const { rank, counter, device } = parseStamp(stamp)!;
        return [group, makeStamp(rank, to, device, counter)];
      }),
    );
    return { ...row, stamps };
  });
}
