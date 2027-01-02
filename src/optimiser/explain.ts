// Why it is this dish and this shop, in numbers; screens make the sentences. See docs/plans/WP-9.md,
// section 6.
import type { Id, MealReason, OptimiseInput, PriceQuote, ShopOption, WeekPlan } from '../domain/types.ts';
import { dishId, mealKey } from '../logic/nutrition.ts';
import { doubtOf, guessedLead, isSurelyBetter, shareOf } from './choice.ts';
import { inOrder } from './in-order.ts';
import { createModel, createState, patternOf, type Pattern } from './model.ts';
import type { Priced } from './price.ts';
import { setTo } from './search.ts';
import { openWorld, type World } from './world.ts';

// ---------------------------------------------------------------- dishes

/** The dishes that a plan has at the places of its own pattern; -1 = not to be had any more. */
export function dishesOf(world: World, pattern: Pattern): number[] {
  const { recipes } = world.input;
  const batchAt = batchesAt(world, pattern);
  return pattern.places.map(({ candidates }, at) => {
    const recipe = recipes.get(batchAt[at]![0]?.recipeId ?? '');
    return recipe ? candidates.findIndex(({ dish }) => dish.id === dishId(recipe)) : -1;
  });
}

/** By place, what is cooked for it in the plan that the pattern was taken from. */
function batchesAt(world: World, { plan, places }: Pattern): WeekPlan['batches'][] {
  const batchOf = new Map(plan.batches.map((batch) => [batch.id, batch]));
  const mealOf = new Map(plan.meals.map((meal) => [mealKey(meal), meal]));
  return places.map(({ meals }) => {
    const found = meals.flatMap(({ person, day, slot }) => {
      const personId = world.week.people[person]!.id;
      const meal = mealOf.get(mealKey({ personId, date: world.dateOf(day), slot }));
      const batch = batchOf.get(meal?.batchId ?? '');
      return batch ? [batch] : [];
    });
    return [...new Set(found)];
  });
}

/** By batch, by how much another dish would be better at its place; more than 0 = it would win. */
function leadsOfOthers(world: World, plan: WeekPlan, shops: readonly number[]): Map<Id, number> {
  const pattern = patternOf(world, plan);
  const state = createState(createModel(world, pattern), shops);
  const chosen = dishesOf(world, pattern);
  setTo(state, chosen);
  const leads = new Map<Id, number>();
  batchesAt(world, pattern).forEach((batches, place) => {
    const own = chosen[place]!;
    let lead = Infinity;
    if (own >= 0) {
      state.take(place);
      const others = state.allowed[place]!.filter((candidate) => candidate !== own);
      lead = state.added(place, own) - Math.min(...others.map((other) => state.added(place, other)));
      state.put(place, own);
    }
    for (const batch of batches) leads.set(batch.id, lead);
  });
  return leads;
}

/** The same comparison without one thing that may have decided it, each made when it is first asked for. */
export function createReasons(world: World) {
  const { input, chains } = world;
  const open = (more: Partial<OptimiseInput>) => {
    let other: World | null = null;
    return () => (other ??= openWorld({ ...input, ...more }, chains));
  };
  const without = {
    useBy: open({ spoilWeight: 0 }),
    offer: open({ useUsualPrices: true }),
    // Nobody would buy a speciality item for this week only, so what is at home of these stays.
    stock: open({
      stock: input.stock.filter((item) => world.week.ingredients.get(item.ingredientId)?.stockUp),
    }),
  };

  /** For each batch of a priced week, in its order. */
  return (plan: WeekPlan, priced: Priced, shops: readonly number[], kept: ReadonlySet<Id>): MealReason[] => {
    const facts = factsOf(world, plan, priced);
    const now = leadsOfOthers(world, plan, shops);
    const leads = new Map<keyof typeof without, Map<Id, number>>();
    const wouldLose = (batchId: Id, what: keyof typeof without): boolean => {
      let then = leads.get(what);
      if (!then) leads.set(what, (then = leadsOfOthers(without[what](), plan, shops)));
      // The quick amounts may like another dish better as it is: then it has to get worse.
      return (then.get(batchId) ?? Infinity) > Math.max(0, now.get(batchId)!) + 1e-6;
    };
    return facts.map((one): MealReason => {
      const { batchId, usesUp, offers } = one;
      if (kept.has(batchId)) return { ...one, why: 'kept' };
      const possible = {
        useBy: usesUp.some((use) => use.useBy !== null),
        offer: offers.length > 0,
        stock: usesUp.length > 0,
      };
      // Dishes before the trip have no place of their own: there is only what is at home.
      if (!now.has(batchId)) return { ...one, why: possible.stock ? 'stock' : 'price' };
      const why = (['useBy', 'offer', 'stock'] as const).find(
        (what) => possible[what] && wouldLose(batchId, what),
      );
      return { ...one, why: why ?? 'price' };
    });
  };
}

/** What each batch uses from home, and which offers. */
export function factsOf(
  { input, quotesOf }: World,
  plan: WeekPlan,
  { uses, boughtFor, lines }: Pick<Priced, 'uses' | 'boughtFor' | 'lines'>,
): Omit<MealReason, 'why'>[] {
  const itemOf = new Map(input.stock.map((item) => [item.id, item]));
  const offerOf = new Map(input.offers.map((offer) => [offer.id, offer]));
  const bought = lines.flatMap(({ ingredientId, chain, buys }) =>
    buys.flatMap(({ quote, times }) => {
      if (quote.basis !== 'offer' || quote.offerId === undefined) return [];
      const shelf = cheapest((quotesOf.get(ingredientId) ?? []).filter((one) => one.chain === chain));
      // The price of loose goods is for a kilogram here, but not the one in the leaflet.
      const usual = (!quote.loose && offerOf.get(quote.offerId)?.usualCents) || null;
      const instead = shelf ? perGram(shelf) * quote.packGrams * quote.packCount : usual;
      return [
        {
          offerId: quote.offerId,
          ingredientId,
          savingCents:
            instead === null ? null : Math.max(0, Math.round(times * (instead - quote.priceCents))),
          estimated: shelf?.basis === 'estimate',
        },
      ];
    }),
  );
  return plan.batches.map(({ id }) => {
    const usesUp = new Map<Id, MealReason['usesUp'][number]>();
    for (const { stockId, ingredientId, batchId, grams } of uses) {
      if (batchId !== id) continue;
      const item = itemOf.get(stockId)!;
      const known = usesUp.get(stockId)?.grams ?? 0;
      usesUp.set(stockId, {
        stockId,
        ingredientId,
        grams: known + grams,
        useBy: item.useBy,
        rough: item.level !== 'exact',
      });
    }
    return {
      batchId: id,
      usesUp: [...usesUp.values()].sort(byUseBy),
      offers: bought.filter(({ ingredientId }) => boughtFor.get(ingredientId)?.has(id)),
    };
  });
}

/** What has to be used first, first; without a date last. */
const byUseBy = (a: MealReason['usesUp'][number], b: MealReason['usesUp'][number]): number => {
  const [one, other] = [`${a.useBy ?? '~'}|${a.stockId}`, `${b.useBy ?? '~'}|${b.stockId}`];
  return one < other ? -1 : one > other ? 1 : 0;
};
const perGram = (quote: PriceQuote): number => quote.priceCents / (quote.packGrams * quote.packCount);
/** The cheapest ordinary price, by the gram. */
const cheapest = (quotes: readonly PriceQuote[]): PriceQuote | undefined =>
  quotes.filter((quote) => quote.basis !== 'offer').sort((a, b) => perGram(a) - perGram(b))[0];

// ---------------------------------------------------------------- the shop

/** One option against another, in cents. More than 0 speaks for the first one. */
export interface ShopReasons {
  chains: string[];
  against: string[];
  /** The three parts of its lead: food, food at home that spoils, and taste with variety. */
  foodCents: number;
  spoilingCents: number;
  tasteCents: number;
  /** So much of the lead rests on guessed prices: with the other shop's prices it would be gone. */
  guessedCents: number;
  /** By so much the estimates of single foods may be wrong, on top. */
  errorCents: number;
  /** The lead is more than both; otherwise nobody should claim a saving. */
  isSure: boolean;
  /** Part of the till that is only estimated, from 0 to 1. */
  estimatedShare: number;
  /** What is on its list without a known price there, the dearest first. */
  guessed: Id[];
  /** What the other option buys and this shop does not sell. */
  notSold: Id[];
}

/** Why one option and not the other. Pure and quick; `input` is that of the comparison. */
export function explainShop(given: OptimiseInput, option: ShopOption, other: ShopOption): ShopReasons {
  const input = inOrder(given);
  const world = openWorld(input, [...new Set([...option.chains, ...other.chains])].sort());
  const foodCents = other.foodCostCents - option.foodCostCents;
  const spoilingCents = Math.round(input.spoilWeight * (other.spoilingCents - option.spoilingCents));
  const lead = other.scoreCents - option.scoreCents;
  const guessOf = (one: ShopOption, two: ShopOption): number => guessedLead(world, one, two);
  const { guessedCents, errorCents } = doubtOf(option, other, input, guessOf);
  const shops = option.chains.map((chain) => world.chains.indexOf(chain));
  return {
    chains: option.chains,
    against: other.chains,
    foodCents,
    spoilingCents,
    tasteCents: lead - foodCents - spoilingCents,
    guessedCents,
    errorCents,
    isSure: isSurelyBetter(option, other, input, guessOf),
    estimatedShare: shareOf(option),
    guessed: option.lines
      .filter((line) => line.buys.some(({ quote }) => quote.basis === 'estimate'))
      .sort((a, b) => b.estimatedCents - a.estimatedCents || (a.ingredientId < b.ingredientId ? -1 : 1))
      .map((line) => line.ingredientId),
    notSold: other.lines
      .map((line) => line.ingredientId)
      .filter((id) => shops.every((shop) => world.foodOf(id).units[shop]!.length === 0)),
  };
}
