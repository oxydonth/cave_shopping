// The offers the matcher is not sure of (WP-8, "Questions"): it never uses one until somebody has
// said what it is. Pure: `today` is passed in.
import type { DateStr, Id, Ingredient, Offer, Question, Write } from '../../domain/types.ts';
import { titleKey } from '../../prices/match.ts';
import { packGrams } from '../../prices/units.ts';
import { rowId } from '../../sync/ids.ts';
import { fitFor } from '../model/logic.ts';
import { activeShops } from '../offer-entry/shops.ts';
import type { Snapshot } from '../port.ts';
import { priceBook } from './prices.ts';

/**
 * Foods of the dishes that at least one of the household may eat, with the number of those dishes:
 * only they are worth asking about.
 */
export function askedFoods({ recipes, people, ingredients }: Snapshot): ReadonlyMap<Id, number> {
  const foods = new Map<Id, number>();
  for (const recipe of recipes.values()) {
    if (recipe.retired || !people.some((person) => fitFor(recipe, person, ingredients).fits)) continue;
    for (const { ingredientId } of recipe.items) foods.set(ingredientId, (foods.get(ingredientId) ?? 0) + 1);
  }
  return foods;
}

/** The grams of each food that the planned weeks still have to buy. */
function toBuy(list: Snapshot['list']): ReadonlyMap<Id, number> {
  const grams = new Map<Id, number>();
  for (const row of list) {
    if (row.list !== 'week' || !row.ingredientId || row.checked || row.finished) continue;
    grams.set(row.ingredientId, (grams.get(row.ingredientId) ?? 0) + (row.neededGrams ?? 0));
  }
  return grams;
}

/**
 * Those of the shops that are on, what is worth most first: what an answer could save on what the
 * planned weeks still have to buy, then on the dishes that could be planned.
 */
export function openQuestions(s: Snapshot, today: DateStr): Question[] {
  const shops = new Set(activeShops(s.shops).map((shop) => shop.chain));
  const offerOf = new Map(s.offers.filter((o) => shops.has(o.chain)).map((offer) => [offer.id, offer]));
  const dishes = askedFoods(s);
  const needed = toBuy(s.list);
  const worth = ({ offerId, suggested, savingCents }: Question): [number, number] => {
    const offer = offerOf.get(offerId)!;
    const id = suggested.find((one) => dishes.has(one))!;
    const food = s.ingredients.get(id);
    const grams = food && offer.pack ? packGrams(food, offer.pack, offer.title) : null;
    const packs = grams ? Math.ceil((needed.get(id) ?? 0) / (grams * offer.packCount)) : 0;
    const saving = savingCents ?? 0;
    return [packs * saving, dishes.get(id)! * saving];
  };
  return priceBook(s, today)
    .questions(new Set(dishes.keys()))
    .filter((question) => offerOf.has(question.offerId))
    .map((question) => ({ question, worth: worth(question) }))
    .sort((a, b) => b.worth[0] - a.worth[0] || b.worth[1] - a.worth[1])
    .map(({ question }) => question);
}

/** The price level at which the answer was given: a far other price is asked about again. */
function level(offer: Offer, food: Ingredient | undefined): number | null {
  const grams = food && offer.pack ? packGrams(food, offer.pack, offer.title) : null;
  if (!grams || !offer.pack) return null;
  return Math.round((offer.priceCents * 1000) / (grams * (offer.pack.loose ? 1 : offer.packCount)));
}

/**
 * Remembered for both phones: what this shop sells under this title is this food, or with no food
 * is none of ours.
 */
export function decide(offer: Offer, food: Ingredient | null, me: Id | null): Write {
  const fixed = { chain: offer.chain, titleKey: titleKey(offer) };
  return {
    table: 'match_decisions',
    id: rowId('match_decisions', fixed),
    patch: {
      ...fixed,
      ingredientIds: food ? [food.id] : [],
      verdict: food ? 'is' : 'never',
      decidedBy: me,
      centsPerKg: food ? level(offer, food) : null,
    },
  };
}
