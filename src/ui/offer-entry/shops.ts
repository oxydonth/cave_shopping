// The household's shops (WP-7, "In the app"). Pure: WP10's comparison uses it too.
import type { Shop } from '../../domain/types.ts';

export const MOST_ON = 5;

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
