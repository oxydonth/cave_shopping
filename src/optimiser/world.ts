// What all weeks of one comparison share: the days, the food at home, the prices of every food in every
// shop, and the dishes that are possible at all.
import { addDays } from '../domain/dates.ts';
import type {
  DateStr,
  Id,
  Ingredient,
  OptimiseInput,
  PriceQuote,
  Problem,
  Recipe,
  StockItem,
  WeekInput,
  WeekPlan,
} from '../domain/types.ts';
import { daysBetween } from '../logic/days.ts';
import { allowedFor } from '../logic/fit.ts';
import { isKnown } from '../logic/fixed.ts';
import { THAWED_DAYS } from '../logic/limits.ts';
import { dishId } from '../logic/nutrition.ts';
import { isLoose } from '../logic/packs.ts';
import { defaultPlace, freezerSpace, isFrozenGoods } from '../logic/place.ts';
import { allocate } from '../logic/stock.ts';
import { openKitchen, type Kitchen } from '../logic/week/kitchen.ts';
import { withTastes } from '../logic/week/tastes.ts';
import type { Row } from './model.ts';
import { CAP_DISHES, FREEZABLE_LOSS, KEEPS_DAYS } from './limits.ts';
import { goodsOf, tableFor, unitsOf, type Goods, type Table, type Unit } from './packs.ts';

const EPSILON = 1e-6;

/** Food at home that no other plan needs. Days are counted from the first day of the week. */
export interface Lot {
  item: StockItem;
  grams: number;
  /** Last day it is good; Infinity if it has no date. */
  until: number;
  isOpen: boolean;
  isFrozen: boolean;
  isCold: boolean;
  /** Once begun it lasts only `span` days. */
  begins: boolean;
  span: number;
  canFreeze: boolean;
}
export interface Food {
  at: number;
  ingredient: Ingredient;
  /** Cents for a gram at the usual price, the same for every shop; 0 if nobody knows a price. */
  usual: number;
  goods: Goods;
  /** Room that a gram takes in the freezer. */
  room: number;
  isFrozenGoods: boolean;
  freezeDays: number;
  lots: Lot[];
  /** A speciality item: agreed for this trip, so it costs nothing here, or not to be bought. */
  special: 'agreed' | 'refused' | null;
  /** By shop; none = not sold there. */
  units: Unit[][];
  tables: (Table | null)[];
}
/** Which food needs how much from an older plan, whatever this week's dishes are. */
export interface Extra {
  ingredientId: Id;
  grams: number;
  date: DateStr;
}

export type World = ReturnType<typeof openWorld>;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
const perGram = (quote: PriceQuote): number => quote.priceCents / (quote.packGrams * quote.packCount);
const latest = (...dates: DateStr[]): DateStr => dates.sort().at(-1)!;

/** So many times the cap is what the first table of a food reaches to; it grows if more is needed. */
const FIRST_TABLE = 2;

/** `chains`: the shops that are compared; the others only help to know what a food usually costs. */
export function openWorld(input: OptimiseInput, chains: readonly string[] = input.chains) {
  const problems = new Map<string, Problem>();
  const warn = (problem: Omit<Problem, 'code' | 'severity'>): void => {
    problems.set([problem.ingredientId, problem.date].join('|'), {
      code: 'badInput',
      severity: 'warning',
      ...problem,
    });
  };
  const { ingredients, today } = input;
  const trip = input.tripDay === null ? null : latest(input.tripDay, today, input.nextOpenDay ?? today);
  // Of what is nearly used up nobody knows whether anything is left.
  const stock = input.stock.filter((item) => item.level !== 'low');

  // ---------------------------------------------------------------- what other plans take and leave
  const empty: WeekPlan = {
    id: input.id,
    weekStart: input.weekStart,
    shoppingDay: trip ?? input.shoppingDay,
    batches: [],
    meals: [],
    guests: [],
  };
  const before = allocate(empty, stock, input.recipes, ingredients, today, {
    open: input.open,
    freezerGrams: input.freezerGrams,
  });
  // ---------------------------------------------------------------- speciality items
  const stockUpTrip = new Set(input.stockUpTrip);
  const atHome = new Set(before.free.map((item) => item.ingredientId));
  const isRefused = (id: Id): boolean =>
    !!ingredients.get(id)?.stockUp && !atHome.has(id) && !stockUpTrip.has(id);
  const mustKnow = new Set<Id>([
    ...input.keep.batches.map((batch) => batch.recipeId),
    ...input.open.flatMap((plan) => plan.batches.map((batch) => batch.recipeId)),
    ...(input.current?.batches.map((batch) => batch.recipeId) ?? []),
  ]);
  const usual = new Set(
    input.people.flatMap((person) => Object.values(person.usual).map(({ recipeId }) => recipeId)),
  );
  const lacking = (recipe: Recipe): Id[] => [
    ...new Set(recipe.items.map((row) => row.ingredientId).filter(isRefused)),
  ];
  const isBlocked = (recipe: Recipe): boolean => !usual.has(dishId(recipe)) && lacking(recipe).length > 0;
  /** Dishes that no week may choose although this phone knows them, because other plans hold them. */
  const neverChosen = new Set<Id>();
  const recipes = new Map<Id, Recipe>();
  for (const [id, recipe] of input.recipes) {
    if (!isBlocked(recipe)) recipes.set(id, recipe);
    else if (mustKnow.has(id)) {
      neverChosen.add(id);
      recipes.set(id, { ...recipe, retired: true });
    }
  }

  // ---------------------------------------------------------------- the week as WP4 sees it
  const given: WeekInput = {
    id: input.id,
    weekStart: input.weekStart,
    shoppingDay: trip ?? input.shoppingDay,
    people: input.people,
    recipes,
    ingredients,
    today,
    open: input.open,
    stock,
    seed: input.seed,
    freezerGrams: input.freezerGrams,
    cookDays: input.cookDays,
    keep: input.keep,
    recentRecipes: input.recentRecipes,
    guests: input.guests,
    timeLimits: input.timeLimits,
    ratings: input.ratings,
    ...(input.eaten && { eaten: input.eaten }),
    ...(input.prefer && { prefer: input.prefer }),
    // Until the trip there is only what is at home, whether the shops are closed or not.
    ...(trip !== null && trip > today && trip > input.weekStart
      ? { nextOpenDay: trip }
      : input.nextOpenDay && { nextOpenDay: input.nextOpenDay }),
  };
  const { input: week, replaced } = withTastes(given);
  const kitchen: Kitchen = openKitchen(week);
  const dayOf = (date: DateStr): number => daysBetween(input.weekStart, date);
  const todayAt = dayOf(today);
  const tripAt = trip === null ? Infinity : dayOf(trip);

  /** This trip brings what an older plan left for it, and what the caller knows of beyond that. */
  const takenOver = new Map<Id, number>();
  for (const need of before.needs)
    if (need.takenOverGrams) takenOver.set(need.ingredientId, need.takenOverGrams);
  const fromOpen: Extra[] = before.needs.flatMap(({ ingredientId, takenOverGrams, firstUse }) =>
    takenOverGrams ? [{ ingredientId, grams: takenOverGrams, date: firstUse }] : [],
  );
  const carried: Extra[] = [];
  if (trip !== null)
    for (const { ingredientId, grams, firstUse } of input.carried ?? []) {
      if (!ingredients.has(ingredientId)) continue;
      const known = Math.min(grams, takenOver.get(ingredientId) ?? 0);
      takenOver.set(ingredientId, (takenOver.get(ingredientId) ?? 0) - known);
      if (grams - known > EPSILON)
        carried.push({ ingredientId, grams: grams - known, date: latest(firstUse, trip) });
    }
  const lotsOf = new Map<Id, Lot[]>();
  for (const item of before.free) {
    const ingredient = ingredients.get(item.ingredientId);
    if (!ingredient || !(item.grams > EPSILON)) continue;
    const until = item.useBy === null ? Infinity : dayOf(item.useBy);
    if (until < todayAt || (ingredient.rawAnimal && item.useBy === null)) continue;
    lotsOf.set(item.ingredientId, [...(lotsOf.get(item.ingredientId) ?? []), lotOf(item, ingredient, until)]);
  }

  for (const [id, lots] of lotsOf)
    lotsOf.set(
      id,
      lots.sort(
        (a, b) =>
          (a.until === b.until ? 0 : a.until - b.until) ||
          a.grams - b.grams ||
          Number(a.isFrozen) - Number(b.isFrozen) ||
          Number(a.isOpen) - Number(b.isOpen),
      ),
    );

  // ---------------------------------------------------------------- prices
  const offerOf = new Map(input.offers.map((offer) => [offer.id, offer]));
  const notSold = new Set(input.notSold.map((one) => `${one.chain}|${one.ingredientId}`));
  const quotesOf = new Map<Id, PriceQuote[]>();
  for (const quote of input.quotes) {
    if (!input.chains.includes(quote.chain) || !ingredients.has(quote.ingredientId)) continue;
    if (quote.basis === 'offer') {
      if (input.useUsualPrices) continue;
      const offer = quote.offerId === undefined ? undefined : offerOf.get(quote.offerId);
      if (trip === null || !offer || trip < offer.validFrom || trip > offer.validTo) {
        if (trip !== null) warn({ ingredientId: quote.ingredientId, date: trip });
        continue;
      }
    }
    const list = quotesOf.get(quote.ingredientId);
    if (list) list.push(quote);
    else quotesOf.set(quote.ingredientId, [quote]);
  }
  /** An offer whose last day is only assumed may be over. */
  const isEstimated = (quote: PriceQuote): boolean =>
    quote.basis === 'estimate' ||
    (quote.offerId !== undefined && !!offerOf.get(quote.offerId)?.validToAssumed);
  const usualPrice = (quotes: readonly PriceQuote[]): number => {
    const cheapest = (isMeant: (quote: PriceQuote) => boolean): number[] =>
      input.chains.flatMap((chain) => {
        const here = quotes.filter(
          (quote) => quote.chain === chain && quote.priceCents > 0 && isMeant(quote),
        );
        return here.length > 0 ? [Math.min(...here.map(perGram))] : [];
      });
    const ordinary = cheapest((quote) => quote.basis !== 'offer');
    const all = ordinary.length > 0 ? ordinary : cheapest(() => true);
    return all.length > 0 ? median(all) : 0;
  };
  const amounts = new Map<Id, number[]>();
  for (const recipe of input.recipes.values()) {
    if (recipe.retired || !isKnown({ recipes: input.recipes, ingredients }, { recipeId: recipe.id }))
      continue;
    const byFood = new Map<Id, number>();
    for (const { ingredientId, grams } of recipe.items)
      byFood.set(
        ingredientId,
        (byFood.get(ingredientId) ?? 0) + grams / ingredients.get(ingredientId)!.edibleShare,
      );
    for (const [id, grams] of byFood) {
      const list = amounts.get(id);
      if (list) list.push(grams);
      else amounts.set(id, [grams]);
    }
  }

  const foods: Food[] = [];
  const foodAt = new Map<Id, Food>();
  const foodOf = (id: Id): Food => {
    const known = foodAt.get(id);
    if (known) return known;
    const ingredient = ingredients.get(id)!;
    const quotes = quotesOf.get(id) ?? [];
    const price = usualPrice(quotes);
    // A lactose-free version is used in the amounts of the food it replaces.
    const used = amounts.get(id) ?? amounts.get(ingredient.versionOf ?? '') ?? [0];
    const sizes = ingredient.packs.map((pack) => pack.grams).filter((grams) => grams > 0);
    const cap = Math.max(sizes.length > 0 ? Math.min(...sizes) : 0, CAP_DISHES * median(used));
    const goods = goodsOf(ingredient, price, cap, input.freezerGrams);
    const units = chains.map((chain) =>
      trip === null || notSold.has(`${chain}|${id}`)
        ? []
        : unitsOf(
            quotes.filter((quote) => quote.chain === chain),
            ingredient,
            isEstimated,
          ),
    );
    chains.forEach((chain, at) => {
      if (trip !== null && units[at]!.length === 0 && !notSold.has(`${chain}|${id}`) && !ingredient.stockUp)
        warn({ ingredientId: id });
    });
    const food: Food = {
      at: foods.length,
      ingredient,
      usual: price,
      goods,
      room: freezerSpace(ingredient, 1),
      isFrozenGoods: isFrozenGoods(ingredient),
      freezeDays: ingredient.keepsDays.frozen ?? -1,
      lots: lotsOf.get(id) ?? [],
      special: !ingredient.stockUp ? null : stockUpTrip.has(id) ? 'agreed' : 'refused',
      units,
      tables: units.map((list) => tableFor(list, goods, Math.max(1, FIRST_TABLE * cap))),
    };
    foods.push(food);
    foodAt.set(id, food);
    return food;
  };

  const blocking = new Map<Id, number>();
  for (const recipe of input.recipes.values()) {
    if (recipe.retired || usual.has(dishId(recipe))) continue;
    const missing = lacking(recipe);
    if (missing.length !== 1) continue;
    if (input.people.some((person) => allowedFor(recipe, person, ingredients)))
      blocking.set(missing[0]!, (blocking.get(missing[0]!) ?? 0) + 1);
  }

  return {
    input,
    chains,
    /** The same week for WP4's functions: bought on the day of the trip, kept meals as people eat now. */
    week,
    replaced,
    neverChosen,
    kitchen,
    trip,
    tripAt,
    todayAt,
    dayOf,
    dateOf: (day: number): DateStr => addDays(input.weekStart, day),
    stock,
    foodOf,
    foods,
    /** What each dish takes at each place, kept between patterns. */
    amounts: new Map<string, { rows: Row[]; servings: number[] }>(),
    lotsOf,
    /** What is bought in every shop, whatever the dishes are. */
    fromOpen,
    carried,
    isEstimated,
    quotesOf,
    problems: () => [...problems.values()],
    blockedByStockUp: [...blocking]
      .map(([ingredientId, count]) => ({ ingredientId, recipes: count }))
      .sort((a, b) => b.recipes - a.recipes || (a.ingredientId < b.ingredientId ? -1 : 1)),
  };
}

export function lotOf(item: StockItem, ingredient: Ingredient, until: number): Lot {
  const isGoods = isFrozenGoods(ingredient);
  const isFrozen = item.place === 'freezer';
  const { opened, closed, frozen } = ingredient.keepsDays;
  return {
    item,
    grams: item.grams,
    until,
    isOpen: item.opened,
    isFrozen,
    isCold: !isGoods && (isFrozen || !!item.thawed),
    begins: !isGoods && (isFrozen || (!isLoose(ingredient) && !item.opened)),
    span: isFrozen && !isGoods ? Math.min(THAWED_DAYS, closed) : opened,
    canFreeze: frozen !== undefined && !isFrozen && !item.thawed && until < Infinity,
  };
}

/** Part of the usual price that is lost if this rest of a lot is not used this week; 0 = it keeps. */
export function lossOf(
  { until, begins, isFrozen, span, canFreeze }: Lot,
  isBegun: boolean,
  last: number,
): number {
  const spoils = until <= last || (isBegun && begins && span < KEEPS_DAYS);
  if (!spoils) return 0;
  return canFreeze && !isFrozen ? FREEZABLE_LOSS : 1;
}

/** Room that a new pack of a food gets in the kitchen, for the check with `allocate`. */
export const placeOf = (ingredient: Ingredient): StockItem['place'] => defaultPlace(ingredient, false);
