// Brings an input into one order. The two phones may hold the same rows in another order, and where two
// dishes or shops are equal the first one wins: so the order must be the same everywhere.
import type { OptimiseInput, WeekPlan } from '../domain/types.ts';
import { mealKey } from '../logic/nutrition.ts';

const by = <T>(all: readonly T[], keyOf: (one: T) => string): T[] => {
  const keyed = all.map((one) => ({ key: keyOf(one), one }));
  return keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ one }) => one);
};
const byId = <T extends { id: string }>(all: readonly T[]): T[] => by(all, (one) => one.id);
const inMap = <T>(all: ReadonlyMap<string, T>): Map<string, T> => new Map(by([...all], ([id]) => id));
const inPlan = (plan: WeekPlan): WeekPlan => ({
  ...plan,
  batches: byId(plan.batches),
  meals: by(plan.meals, mealKey),
  guests: by(plan.guests, (guest) => JSON.stringify([guest.batchId, guest.date, guest.slot, guest.servings])),
});

export function inOrder(input: OptimiseInput): OptimiseInput {
  return {
    ...input,
    people: byId(input.people),
    recipes: inMap(input.recipes),
    ingredients: inMap(input.ingredients),
    open: byId(input.open).map(inPlan),
    ...(input.current && { current: inPlan(input.current) }),
    stock: byId(input.stock),
    keep: { batches: byId(input.keep.batches), meals: by(input.keep.meals, mealKey) },
    guests: by(input.guests, (guest) => JSON.stringify([guest.date, guest.slot, guest.servings])),
    recentRecipes: [...input.recentRecipes].sort(),
    chains: [...new Set(input.chains)].sort(),
    ...(input.carried && {
      carried: by(input.carried, (need) => JSON.stringify([need.ingredientId, need.firstUse, need.grams])),
    }),
    quotes: by(input.quotes, (quote) =>
      [
        quote.ingredientId,
        quote.chain,
        quote.packGrams,
        quote.packCount,
        quote.priceCents,
        quote.basis,
        quote.offerId ?? '',
        quote.organic,
        quote.asOf,
      ].join('|'),
    ),
    offers: byId(input.offers),
    coverage: by(input.coverage, (row) => JSON.stringify([row.chain, row.validOn, row.status])),
    notSold: by(input.notSold, (row) => JSON.stringify([row.chain, row.ingredientId])),
  };
}
