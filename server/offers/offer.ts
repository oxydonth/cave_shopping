// What both readers share: the shape of a result, the cleaning of texts, the check
// of one offer and its id. Pure.
import { createHash } from 'node:crypto';
import { addDays, weekStartOf } from '../../src/domain/dates.ts';
import type { DateStr, Id, Offer } from '../../src/domain/types.ts';

export type ReadOffer = Omit<Offer, 'source' | 'fetchedAt'>;

export interface ReadResult {
  offers: ReadOffer[];
  seen: number; // products on the page
  food: number; // of those, food; the three counts below are food only
  noPrice: number;
  noPack: number;
  baseChecked: number;
  baseAgreed: number;
  branchMatched: number | null; // share of this week's food in the branch list; null = no list
  badItems: number;
  unreadDeals: number;
  emptyFood: number; // food categories of the page without a single product
}

export type Reason =
  | 'http'
  | 'refused'
  | 'tooSmall'
  | 'tooLarge'
  | 'timeout'
  | 'noData'
  | 'wrongWeek'
  | 'tooFew'
  | 'badPrices'
  | 'badItems'
  | 'branch'
  | 'robots'
  | 'robotsUnread' // what came as robots.txt is none, so nothing is allowed
  | 'interrupted'
  | 'preview'; // this week is fine, next week failed

/** A page that cannot be read at all. It carries the reason and nothing of the page. */
export class ReadError extends Error {
  readonly reason: 'noData' | 'wrongWeek';
  constructor(reason: 'noData' | 'wrongWeek') {
    super(reason);
    this.reason = reason;
  }
}

export const emptyResult = (): ReadResult => ({
  offers: [],
  seen: 0,
  food: 0,
  noPrice: 0,
  noPack: 0,
  baseChecked: 0,
  baseAgreed: 0,
  branchMatched: null,
  badItems: 0,
  unreadDeals: 0,
  emptyFood: 0,
});

export type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A step of the path to the data. Missing means that the page has changed. */
export function object(value: unknown): Json {
  if (!isObject(value)) throw new ReadError('noData');
  return value;
}
export function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new ReadError('noData');
  return value;
}
export function parseData(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ReadError('noData');
  }
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// What a reader takes from a page passes here. A text over its limit, as it stands,
// decoded or in NFKC, is dropped: it is never cut and then read.
export const MOST = { id: 40, name: 120, line: 200, text: 10_000 };
export const MOST_PAGE = 6_000_000; // characters, no less than a fetched page can have
// characters of descriptions that one page may add up to
const MOST_PAGE_TEXT = 1_000_000;

const within = (text: string, most: number) => text.length <= most && text.normalize('NFKC').length <= most;

/** An article number or the like; '' where it is too long. */
export const idOf = (value: unknown): string => {
  const id = textOf(value);
  return id.length <= MOST.id ? id : '';
};

function decode(text: string): string {
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] !== '#') return NAMED[name.toLowerCase()] ?? whole;
      const code = Number(name[1]!.toLowerCase() === 'x' ? `0${name.slice(1)}` : name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/(?!\n)\p{Cc}/gu, '')
    .replace(/\p{Surrogate}/gu, '\ufffd'); // "&#xD800;" alone is no character
}

/**
 * Entities decoded, line breaks as "\n", other control characters removed; null
 * where the text is too long.
 */
export function decodeText(value: unknown): string | null {
  const raw = textOf(value);
  if (raw.length > MOST.text) return null;
  const text = decode(raw);
  return within(text, MOST.text) ? text : null;
}

/** One line to be shown as plain text; null where it is too long for a name. */
export function cleanText(value: unknown): string | null {
  const raw = textOf(value);
  if (raw.length > MOST.line * 5) return null; // no entity of a character is longer
  // marks that turn the writing direction would let a text show as another one
  const line = decode(raw)
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return within(line, MOST.name) ? line : null;
}

/** Counts the descriptions of one page and gives up where they are too much. */
export function textBudget(): (text: string | null) => void {
  let used = 0;
  return (text) => {
    used += text === null ? 0 : text.normalize('NFKC').length;
    if (used > MOST_PAGE_TEXT) throw new ReadError('noData');
  };
}

export function isDate(value: unknown): value is DateStr {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && addDays(value, 0) === value;
}

/** Monday and Sunday of the calendar week of a day. Offer weeks are calendar weeks. */
export function calendarWeek(day: DateStr): { monday: DateStr; sunday: DateStr } {
  const monday = weekStartOf(day, 7);
  return { monday, sunday: addDays(monday, 6) };
}

export const overlaps = (from: DateStr, to: DateStr, first: DateStr, last: DateStr) =>
  from <= last && to >= first;

const NAMESPACE = '7b0e4c1a-5d2f-4a86-9c3e-1f6a8b2d9e47';

/** UUID v5 of the naming columns, so a second run updates instead of duplicating. */
export function offerId(
  chain: string,
  articleNo: string,
  validFrom: DateStr,
  condition: Offer['condition'],
): Id {
  const hash = createHash('sha1')
    .update(Buffer.from(NAMESPACE.replaceAll('-', ''), 'hex'))
    .update(['offers', chain, articleNo, validFrom, condition].join('/'))
    .digest();
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.toString('hex', 0, 16);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

const cents = (value: number) => Number.isInteger(value) && value >= 1 && value <= 50_000;

export function isSound(offer: ReadOffer): boolean {
  const { pack, validFrom, validTo } = offer;
  return (
    offer.title !== '' &&
    /^[A-Za-z0-9-]{1,20}$/.test(offer.articleNo ?? '') &&
    cents(offer.priceCents) &&
    (offer.usualCents === null || cents(offer.usualCents)) &&
    (pack === null || (pack.amount >= 1 && pack.amount <= 50_000)) &&
    Number.isInteger(offer.packCount) &&
    offer.packCount >= 1 &&
    offer.packCount <= 100 &&
    isDate(validFrom) &&
    isDate(validTo) &&
    validFrom <= validTo &&
    validTo <= addDays(validFrom, 21)
  );
}

/** The offers of one food item, checked one by one. A bad one never spoils the rest. */
export interface Found {
  offer: ReadOffer;
  compared: boolean;
  agreed: boolean;
}

/**
 * Adds the sound offers to the result. Two of the same id that differ only in their
 * end keep the earlier one; two that differ otherwise are both left out.
 */
export function addOffers(result: ReadResult, found: Found[]): void {
  const byId = new Map<Id, Found | null>();
  for (const next of found) {
    const { id } = next.offer;
    const before = byId.get(id);
    if (before === undefined) byId.set(id, next);
    else if (before !== null) {
      const same = (o: ReadOffer) => JSON.stringify({ ...o, validTo: '' });
      if (same(before.offer) !== same(next.offer)) {
        byId.set(id, null);
        result.badItems++;
      } else if (next.offer.validTo < before.offer.validTo) byId.set(id, next);
    }
  }
  for (const entry of byId.values()) {
    if (!entry) continue;
    result.offers.push(entry.offer);
    if (entry.offer.pack === null) result.noPack++;
    if (entry.compared) result.baseChecked++;
    if (entry.agreed) result.baseAgreed++;
  }
}
