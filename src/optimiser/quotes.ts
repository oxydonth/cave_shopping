// Asks the price book for everything that one comparison needs.
import type { DateStr, Id, PriceBook, PriceQuote } from '../domain/types.ts';

/** What each food costs in each shop on the day of the trip. `cards`: "<chain>:card" or "<chain>:app". */
export function collectQuotes(
  book: PriceBook,
  ingredientIds: Iterable<Id>,
  chains: readonly string[],
  tripDay: DateStr,
  cards: readonly string[],
): PriceQuote[] {
  const mine = [...cards];
  return [...new Set(ingredientIds)].flatMap((id) =>
    // The book keeps its answers: what leaves here is a copy.
    [...new Set(chains)].flatMap((chain) => book.quotes(id, chain, tripDay, mine).map((one) => ({ ...one }))),
  );
}
