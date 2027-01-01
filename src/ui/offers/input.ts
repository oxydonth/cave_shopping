// What the comparison gets (WP-10, "Search"): the week of the sheet "Build a week", with the
// household's shops, their offers and what everything costs there.
import type { DateStr, OptimiseInput, WeekInput } from '../../domain/types.ts';
import { PRICE_MARGIN } from '../../optimiser/limits.ts';
import { collectQuotes } from '../../optimiser/quotes.ts';
import { mealKey } from '../model/logic.ts';
import { activeShops, cardsOf } from '../offer-entry/shops.ts';
import type { Snapshot } from '../port.ts';
import { weekInput } from '../week/index.ts';
import { freshness } from './freshness.ts';
import { priceBook } from './prices.ts';

/**
 * The same week from the newest data, with what was chosen in the sheet: meals out, guests, dishes
 * that stay and a full freezer.
 */
export function newest(week: WeekInput, s: Snapshot, today: DateStr): WeekInput {
  const plan = s.plans.find((one) => one.id === week.id) ?? null;
  const fresh = weekInput(s, today, week.weekStart, {
    plan,
    seed: week.seed,
    ...(week.cookDays !== undefined && { cookDays: week.cookDays }),
    guests: week.guests,
  });
  const meals = new Map(week.keep.meals.map((meal) => [mealKey(meal), meal]));
  // What has happened meanwhile, such as cooking, wins.
  for (const meal of fresh.keep.meals) meals.set(mealKey(meal), meal);
  const batches = new Map([...week.keep.batches, ...fresh.keep.batches].map((batch) => [batch.id, batch]));
  return {
    ...fresh,
    id: week.id,
    keep: { batches: [...batches.values()], meals: [...meals.values()] },
    freezerGrams: week.freezerGrams === 0 ? 0 : fresh.freezerGrams,
  };
}

/** `now` tells how old the offers are; it only matters for whether any shop has checked ones. */
export function optimiseInput(week: WeekInput, s: Snapshot, today: DateStr, now: Date): OptimiseInput {
  const book = priceBook(s, today);
  const shops = activeShops(s.shops);
  const chains = shops.map((shop) => shop.chain);
  const tripDay = week.shoppingDay;
  const isChecked = chains.some(
    (chain) =>
      freshness(
        s.coverage.filter((row) => row.chain === chain),
        tripDay,
        now,
      ).status !== 'unchecked',
  );
  const current = s.plans.find((one) => one.id === week.id);
  // Speciality items the household has agreed to buy: they were taken from the stock-up list.
  const agreed = s.list.flatMap((row) =>
    row.source === 'manual' && row.list === 'week' && row.ingredientId && !row.finished
      ? [row.ingredientId]
      : [],
  );
  return {
    ...week,
    tripDay,
    ...(current && { current }),
    chains,
    usualChain: s.settings.usualChain,
    // Without offers for any shop there is still an answer: at usual prices, and it says so.
    ...(!isChecked && { useUsualPrices: true }),
    ...(agreed.length && { stockUpTrip: [...new Set(agreed)].sort() }),
    quotes: collectQuotes(book, s.ingredients.keys(), chains, tripDay, cardsOf(shops)),
    offers: s.offers,
    coverage: s.coverage,
    notSold: book.notSold,
    thresholdCents: s.settings.secondShopCents,
    priceMargin: PRICE_MARGIN,
    spoilWeight: s.settings.spoilWeight,
  };
}
