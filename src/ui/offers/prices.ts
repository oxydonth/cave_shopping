// The price book of the household, from the stored offers and prices. Made once for each state of the
// data: every offer is matched to a food, which is too much to repeat for each row of the list.
import { aliases, sharedAliases } from '../../data/ingredients/aliases.ts';
import type { DateStr, PriceBook } from '../../domain/types.ts';
import { createPriceBook } from '../../prices/book.ts';
import { decisionKey } from '../../prices/match.ts';
import { starterPrices } from '../../prices/starter/index.ts';
import type { Snapshot } from '../port.ts';

type Data = Pick<Snapshot, 'offers' | 'pricePoints' | 'decisions' | 'notSold' | 'ingredients'>;

let made: { from: unknown[]; book: PriceBook } | null = null;

export function priceBook(s: Data, today: DateStr): PriceBook {
  const from = [s.offers, s.pricePoints, s.decisions, s.notSold, s.ingredients, today];
  if (made && made.from.every((value, at) => value === from[at])) return made.book;
  const book = createPriceBook({
    offers: s.offers,
    points: s.pricePoints,
    // The snapshot's key is "<chain>|<title key>", and a chain has no "|".
    decisions: [...s.decisions].map(([key, decision]) => {
      const at = key.indexOf('|');
      return [decisionKey(key.slice(0, at), key.slice(at + 1)), decision];
    }),
    ingredients: [...s.ingredients.values()],
    starter: starterPrices,
    brands: [],
    shared: sharedAliases(aliases, s.ingredients).map(({ word, ids }) => [word, ids]),
    notSold: s.notSold,
    today,
  });
  made = { from, book };
  return book;
}
