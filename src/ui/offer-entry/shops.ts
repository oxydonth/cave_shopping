// The household's shops (WP-7, "In the app"). Pure: WP10's comparison uses it too.
import type { DateStr, OfferSource, Shop } from '../../domain/types.ts';
import { todayBerlin } from '../../app/today.ts';

export const MOST_ON = 5;

/** Offers older than this may be out of date. */
export const OLD_HOURS = 60;

/** The shops that have a reader; any other has its prices estimated until they can be typed in. */
export const READ_SHOPS: readonly { chain: string; name: string }[] = [
  { chain: 'kaufland', name: 'Kaufland' },
  { chain: 'aldi-nord', name: 'Aldi Nord' },
  { chain: 'penny', name: 'Penny' },
];

/** The key of a shop from its first name; it never changes, so renaming keeps offers and prices. */
export function shopKey(name: string): string {
  const plain = name
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '');
  const key = plain.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (key) return key;
  // A name with no Latin letters: a short hash of it.
  let hash = 0;
  for (const letter of name.trim()) hash = (Math.imul(hash, 31) + letter.codePointAt(0)!) >>> 0;
  return `shop-${hash.toString(36)}`;
}

/** Where a shop's offers come from, and how old they are. */
export type SourceState =
  | { kind: 'manual' | 'branch' | 'never' | 'failed' | 'refused' }
  | { kind: 'ok' | 'old' | 'failedSince'; day: DateStr };

export function sourceState(source: OfferSource | undefined, now: Date): SourceState {
  if (!source || source.mode === 'manual') return { kind: 'manual' };
  // The source says "not enabled" for a shop that refused, until somebody tries again.
  if (source.state === 'refused' && !source.enabled) return { kind: 'refused' };
  if (source.chain === 'kaufland' && !source.branchCode) return { kind: 'branch' };
  if (!source.lastGood) return { kind: source.state === 'failed' ? 'failed' : 'never' };
  const day = todayBerlin(new Date(source.lastGood));
  if (source.state === 'failed') return { kind: 'failedSince', day };
  const hours = (now.getTime() - Date.parse(source.lastGood)) / 3_600_000;
  return { kind: hours > OLD_HOURS ? 'old' : 'ok', day };
}

/** Those that count: if two phones switched on more, the first five by `chain`, on both the same. */
export const activeShops = (shops: readonly Shop[]): Shop[] =>
  shops
    .filter((shop) => shop.isOn)
    .sort((a, b) => (a.chain < b.chain ? -1 : 1))
    .slice(0, MOST_ON);

/** What of a shop's prices a household may pay: "<chain>:card" and "<chain>:app". */
export const cardsOf = (shops: readonly Shop[]): string[] =>
  shops.flatMap(({ chain, hasCard, hasApp }) => [
    ...(hasCard ? [`${chain}:card`] : []),
    ...(hasApp ? [`${chain}:app`] : []),
  ]);
