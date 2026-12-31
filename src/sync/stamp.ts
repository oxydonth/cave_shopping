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
  /** From `server_now` of a reply. */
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
    },
  };
}
