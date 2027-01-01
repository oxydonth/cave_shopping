// What a finished week really costs in certain shops. WP4's `allocate` says what is needed and when, the
// packs are chosen by price, and with the packs in the kitchen it is asked again: nothing may be missing.
import { addDays } from '../domain/dates.ts';
import type {
  Batch,
  DateStr,
  Id,
  Need,
  PlannedLine,
  Problem,
  ShopOption,
  StockItem,
  WeekPlan,
} from '../domain/types.ts';
import { decide, keeping, refillOf, type Decision, type Use } from '../logic/allocation.ts';
import { daysBetween } from '../logic/days.ts';
import { isUsual } from '../logic/fixed.ts';
import { dishId } from '../logic/nutrition.ts';
import { isLoose } from '../logic/packs.ts';
import { freezerSpace } from '../logic/place.ts';
import { potOf } from '../logic/pot.ts';
import { stockAfterCooking } from '../logic/stock.ts';
import { ON_THE_DAY, REPEATED, SAME_CUISINE, SAME_MAIN } from './limits.ts';
import { mainOf, tasteOf } from './model.ts';
import { bestThrough, coverOf, daysOf, type Cover, type Days } from './packs.ts';
import { lossOf, lotOf, placeOf, type Food, type World } from './world.ts';

const EPSILON = 1e-6;
/** Grams that do not matter: amounts are rounded to whole pieces and grams. */
const TOLERANCE = 0.01;
/** Each round buys one more pack of what is still missing. */
const ROUNDS = 6;
const LAST = 6;

export type Priced = Pick<
  ShopOption,
  | 'lines'
  | 'foodCostCents'
  | 'tillCents'
  | 'estimatedCents'
  | 'spoilingCents'
  | 'scoreCents'
  | 'freezerUsed'
  | 'later'
  | 'laterCents'
  | 'stockUp'
  | 'unusedStock'
  | 'toCheck'
> & {
  /** Which stock each dish uses, and what of it is not weighed exactly. */
  uses: { stockId: Id; ingredientId: Id; batchId: Id; grams: number }[];
  /** The dishes that take something of what is bought, by food. */
  boughtFor: ReadonlyMap<Id, ReadonlySet<Id>>;
  /** Why the week cannot be bought like this; empty if it can. */
  problems: Problem[];
};

/** What one food needs from the shop, and what is bought for it. */
interface Basket {
  food: Food;
  needed: number;
  days: Days;
  firstUse: DateStr;
  shop: number;
  cover: Cover;
  worth: number;
  items: StockItem[];
}

const useKey = (use: Use): string => `${use.planIndex}|${use.batchId}|${use.raw}|${use.garnish}`;
const sum = (all: readonly number[]): number => all.reduce((total, one) => total + one, 0);

/** `shops`: positions in the world's chains; none = nothing is bought. `kept`: dishes that nobody chose here. */
export function priceWeek(
  world: World,
  plan: WeekPlan,
  shops: readonly number[],
  kept: ReadonlySet<Id>,
): Priced {
  const { week, input, chains, trip, foodOf, dayOf } = world;
  const { recipes, ingredients, open, today, freezerGrams } = week;
  const { spoilWeight } = input;
  const problems: Problem[] = [];
  const own: WeekPlan = { ...plan, shoppingDay: week.shoppingDay };
  const common = { plan: own, open, recipes, ingredients };
  const first = decide({ ...common, stock: world.stock, today, freezerGrams, tripDay: trip });
  const start = trip ?? today;

  // ---------------------------------------------------------------- what is needed
  const stockUp: Need[] = [];
  const baskets: Basket[] = [];
  const wanted = new Map<Id, Set<string>>();
  const laterUses: Use[] = [];
  const needs = new Map<Id, { date: DateStr; grams: number }[]>();
  for (const one of first.byIngredient) {
    const { id, stockUp: isSpecial } = one.ingredient;
    const refill = first.refills(one) ? refillOf(one) : null;
    if (one.now.length > 0) {
      const food = foodOf(id);
      if (
        isSpecial &&
        (food.special === 'agreed' || one.now.every((use) => !use.own || kept.has(use.batchId)))
      ) {
        // Agreed, or for a dish that the household chose: it is on its own list.
        stockUp.push({
          ingredientId: id,
          grams: sum(one.now.map((use) => use.grams)),
          firstUse: one.now[0]!.date,
        });
        continue;
      }
      wanted.set(id, new Set(one.now.map(useKey)));
      needs.set(
        id,
        one.now.map((use) => ({ date: packDay(one, use), grams: use.grams })),
      );
    } else if (refill) stockUp.push(refill);
  }
  if (shops.length > 0)
    for (const { ingredientId, grams, date } of world.carried)
      needs.set(ingredientId, [...(needs.get(ingredientId) ?? []), { date, grams }]);
  else if (trip !== null)
    for (const { ingredientId } of world.carried)
      problems.push({ code: 'notSold', severity: 'error', ingredientId });

  /** Food for the freezer is taken out of its pack on the day of the trip. */
  function packDay({ ingredient }: Decision, use: Use): DateStr {
    const how = keeping(ingredient, use.raw, use.garnish, daysBetween(start, use.date));
    return how === 'freeze' || use.date < start ? start : use.date;
  }

  /** The packs for a need, in the shop where they cost least; null if nobody sells enough. */
  function choose(
    food: Food,
    days: Days,
    needed: number,
    atLeast: number,
  ): Omit<Basket, 'items' | 'firstUse'> | null {
    let best: Omit<Basket, 'items' | 'firstUse'> | null = null;
    let least = Infinity;
    const more = atLeast - sum(days.grams);
    const asked =
      more > 0 ? { at: days.at, grams: days.grams.map((grams, n) => grams + (n === 0 ? more : 0)) } : days;
    for (const shop of shops) {
      const found = bestThrough(food.units[shop]!, food.goods, asked);
      if (!found || found.cost >= least - EPSILON) continue;
      least = found.cost;
      const prices = [
        found.first.perGram,
        ...(found.second && found.timesSecond > 0 ? [found.second.perGram] : []),
      ];
      best = {
        food,
        needed,
        days,
        shop,
        cover: coverOf(found, food.goods, asked),
        worth: Math.min(food.goods.worth, ...prices),
      };
    }
    return best;
  }
  /** The packs as they lie in the kitchen after the trip. */
  function packsAt({ food, cover }: Omit<Basket, 'items' | 'firstUse'>): StockItem[] {
    const { ingredient } = food;
    const sizes = cover.packs.flatMap(({ grams, count }) => Array.from({ length: count }, () => grams));
    const whole = isLoose(ingredient) ? [sum(sizes)] : sizes;
    return whole.map((grams, n) => ({
      id: `~${ingredient.id}:${n}`,
      ingredientId: ingredient.id,
      grams,
      opened: false,
      useBy: addDays(start, ingredient.keepsDays.closed),
      place: placeOf(ingredient),
      level: 'exact' as const,
    }));
  }
  for (const [id, uses] of needs) {
    const food = foodOf(id);
    const needed = sum(uses.map((use) => use.grams));
    const days = daysOf(uses, needed);
    const found = food.special === 'refused' ? null : choose(food, days, needed, needed);
    if (!found) {
      const isTooLarge = food.special === null && shops.some((shop) => food.units[shop]!.length > 0);
      problems.push({ code: isTooLarge ? 'freezerFull' : 'notSold', severity: 'error', ingredientId: id });
      continue;
    }
    baskets.push({ ...found, items: packsAt(found), firstUse: uses.map((use) => use.date).sort()[0]! });
  }

  // ---------------------------------------------------------------- the same week with the packs at home
  const { stock: atTrip, room: roomBefore } = stockOn(world, own, start, first.byIngredient);
  const goodsRoom = (): number =>
    sum(
      baskets.map(({ food, items }) =>
        food.isFrozenGoods ? food.room * sum(items.map((item) => item.grams)) : 0,
      ),
    );
  const ask = () =>
    decide({
      ...common,
      stock: [...atTrip, ...baskets.flatMap((basket) => basket.items)],
      today: start,
      freezerGrams: Math.max(0, freezerGrams - roomBefore - goodsRoom()),
      tripDay: trip,
    });
  let second = ask();
  /** What the packs should have covered and do not. */
  const missingOf = (one: Decision): number =>
    sum(
      one.unserved.filter((use) => wanted.get(one.ingredient.id)?.has(useKey(use))).map((use) => use.grams),
    );
  for (let round = 0; round < ROUNDS; round++) {
    let isMore = false;
    for (const one of second.byIngredient) {
      if (missingOf(one) <= TOLERANCE) continue;
      const at = baskets.findIndex((basket) => basket.food.ingredient === one.ingredient);
      if (at < 0) continue;
      const { food, days, needed, items, firstUse } = baskets[at]!;
      const next = choose(food, days, needed, sum(items.map((item) => item.grams)) + 1);
      if (!next) continue;
      baskets[at] = { ...next, items: packsAt(next), firstUse };
      isMore = true;
    }
    if (!isMore) break;
    second = ask();
  }
  for (const one of second.byIngredient)
    if (missingOf(one) > TOLERANCE && baskets.some((basket) => basket.food.ingredient === one.ingredient))
      problems.push({ code: 'notFresh', severity: 'error', ingredientId: one.ingredient.id });
  const freezerUsed = roomBefore + second.space + goodsRoom();
  if (freezerUsed > freezerGrams + EPSILON)
    problems.push({ code: 'freezerFull', severity: 'error', actual: freezerUsed, limit: freezerGrams });

  // ---------------------------------------------------------------- what is left, and what comes later
  const decisionOf = new Map(second.byIngredient.map((one) => [one.ingredient.id, one]));
  const uses: Priced['uses'] = [];
  const boughtFor = new Map<Id, Set<Id>>();
  const toCheck = new Set<Id>();
  const itemOf = new Map(input.stock.map((item) => [item.id, item]));
  for (const one of second.byIngredient) {
    for (const use of one.later) if (use.own) laterUses.push(use);
    for (const { stockId, use, grams } of one.served.taken) {
      const item = itemOf.get(stockId.replace(FROZEN, ''));
      if (!use.own) continue;
      if (!item) {
        const { id } = one.ingredient;
        boughtFor.set(id, (boughtFor.get(id) ?? new Set()).add(use.batchId));
        continue;
      }
      uses.push({ stockId: item.id, ingredientId: item.ingredientId, batchId: use.batchId, grams });
      if (item.level !== 'exact') toCheck.add(item.id);
    }
  }
  if (shops.length === 0)
    for (const use of laterUses)
      if (!use.nextTrip && !use.lastDinner)
        problems.push({
          code: 'buyOnDay',
          severity: 'error',
          ingredientId: use.ingredientId,
          date: use.date,
        });

  let keptValue = 0;
  const lines: PlannedLine[] = [];
  for (const { food, shop, cover, worth, items, needed, firstUse } of baskets) {
    const { ingredient, goods } = food;
    const decision = decisionOf.get(ingredient.id);
    const asked = wanted.get(ingredient.id);
    let left = sum(items.map((item) => item.grams));
    let keeps = 0;
    for (const item of items) {
      const taken = sum(
        (decision?.served.taken ?? [])
          .filter((one) => one.stockId === item.id && (one.use.own || asked?.has(useKey(one.use))))
          .map((one) => one.grams),
      );
      left -= taken;
      if (taken > EPSILON || isLoose(ingredient) ? goods.restKeeps : goods.packKeeps)
        keeps += item.grams - taken;
    }
    // What the caller carries over is used up as well, though no plan here knows of it.
    const extra = sum(
      world.carried.filter((one) => one.ingredientId === ingredient.id).map((one) => one.grams),
    );
    keptValue += worth * Math.min(goods.cap, Math.max(0, Math.min(keeps, left - extra)));
    const quotes = [...cover.buys].sort(
      (a, b) => b.quote.priceCents * b.times - a.quote.priceCents * a.times,
    );
    lines.push({
      id: `${chains[shop]!}|${ingredient.id}`,
      ingredientId: ingredient.id,
      chain: chains[shop]!,
      packs: cover.packs,
      quote: quotes[0]!.quote,
      buys: cover.buys,
      neededGrams: needed,
      cents: cover.cents,
      estimatedCents: cover.estimatedCents,
      confirm: input.stock.some(
        ({ ingredientId, level, useBy }) =>
          ingredientId === ingredient.id && level !== 'exact' && (useBy === null || useBy >= firstUse),
      ),
    });
  }

  const later: Need[] = laterUses.map(({ ingredientId, grams, date }) => ({
    ingredientId,
    grams,
    firstUse: date,
  }));
  let laterValue = 0;
  let garnishes = 0;
  for (const use of laterUses) {
    const { usual } = foodOf(use.ingredientId);
    if (usual <= 0) problems.push({ code: 'notSold', severity: 'error', ingredientId: use.ingredientId });
    laterValue += usual * use.grams;
    if (use.garnish && !use.nextTrip) garnishes++;
  }

  let lost = 0;
  const unusedStock: Priced['unusedStock'] = [];
  const firstOf = new Map(first.byIngredient.map((one) => [one.ingredient.id, one]));
  for (const item of world.stock) {
    const ingredient = ingredients.get(item.ingredientId);
    if (!ingredient || !(item.grams > EPSILON) || (item.useBy !== null && item.useBy < today)) continue;
    if (ingredient.rawAnimal && item.useBy === null) continue;
    const isGone = !atTrip.some((one) => one.id.replace(FROZEN, '') === item.id);
    const decision = (isGone ? firstOf : decisionOf).get(item.ingredientId);
    if (!decision) continue;
    const isThis = (id: Id) => id.replace(FROZEN, '') === item.id;
    const left = sum(decision.packs.map((pack, at) => (isThis(pack.id) ? decision.served.left[at]! : 0)));
    const days = decision.served.taken.filter((one) => isThis(one.stockId)).map((one) => one.use.date);
    if (left <= EPSILON) continue;
    const lot = lotOf(item, ingredient, item.useBy === null ? Infinity : dayOf(item.useBy));
    const loss = lossOf(lot, days.length > 0, LAST);
    if (loss === 0) continue;
    const cents = left * loss * foodOf(ingredient.id).usual;
    lost += cents;
    const until = item.useBy !== null && lot.until <= LAST ? item.useBy : addDays(days.sort()[0]!, lot.span);
    unusedStock.push({ stockId: item.id, grams: left, useBy: until, cents: Math.round(cents) });
  }

  const tillCents = sum(lines.map((line) => line.cents));
  const laterCents = Math.round(laterValue);
  const spoilingCents = Math.round(lost);
  const foodCostCents = tillCents - Math.round(keptValue) + laterCents;
  return {
    lines: lines.sort((a, b) => (a.ingredientId < b.ingredientId ? -1 : 1)),
    foodCostCents,
    tillCents,
    estimatedCents: sum(lines.map((line) => line.estimatedCents)),
    spoilingCents,
    scoreCents: Math.round(
      foodCostCents + spoilWeight * spoilingCents + tastes(world, plan) + ON_THE_DAY * garnishes,
    ),
    freezerUsed,
    later,
    laterCents,
    stockUp,
    unusedStock: unusedStock.sort((a, b) => b.cents - a.cents || (a.stockId < b.stockId ? -1 : 1)),
    toCheck: [...toCheck].sort(),
    uses,
    boughtFor,
    problems,
  };
}

/** Marks the part of a lot that has been frozen before the trip. */
const FROZEN = /:frozen$/;

/**
 * The stock on the day of the trip: what is cooked before is gone, and what would not last is frozen.
 * `room`: what that takes in the freezer.
 */
function stockOn(
  world: World,
  plan: WeekPlan,
  day: DateStr,
  decisions: readonly Decision[],
): { stock: StockItem[]; room: number } {
  const { week, stock: now } = world;
  const { recipes, ingredients, open, today } = week;
  if (day <= today) return { stock: now, room: 0 };
  let stock = now;
  let room = 0;
  const plans = [...open, plan];
  const due = (one: WeekPlan): Batch[] =>
    one.batches.filter((batch) => !batch.cooked && batch.cookDate >= today && batch.cookDate < day);
  const cooked = plans
    .flatMap((one) => due(one).map((batch) => ({ one, batch })))
    .sort((a, b) => (a.batch.cookDate < b.batch.cookDate ? -1 : a.batch.cookDate > b.batch.cookDate ? 1 : 0));
  const isDone = new Set<Id>();
  for (const { one, batch } of cooked) {
    if (!potOf(recipes, batch)) continue;
    const others = plans
      .filter((other) => other !== one)
      .map((other) => ({ ...other, batches: other.batches.filter(({ id }) => !isDone.has(id)) }));
    const left = { ...one, batches: one.batches.filter(({ id }) => !isDone.has(id)) };
    stock = stockAfterCooking(left, batch.id, stock, recipes, ingredients, batch.cookDate, { open: others });
    isDone.add(batch.id);
  }
  for (const { ingredient, served } of decisions)
    for (const { stockId, grams, freeze } of served.taken) {
      const item = stock.find((one) => one.id === stockId);
      if (!freeze || !item || item.useBy === null || item.useBy >= day) continue;
      const frozen = {
        ...item,
        id: `${item.id}:frozen`,
        grams: Math.min(grams, item.grams),
        place: 'freezer' as const,
      };
      room += freezerSpace(ingredient, frozen.grams);
      const same = stock.find((one) => one.id === frozen.id);
      stock = [
        ...stock.filter((one) => one !== item && one !== same),
        { ...item, grams: item.grams - frozen.grams },
        {
          ...frozen,
          grams: frozen.grams + (same?.grams ?? 0),
          useBy: addDays(today, ingredient.keepsDays.frozen ?? 0),
        },
      ].filter((one) => one.grams > EPSILON);
    }
  return { stock, room };
}

/** Cents for what people like and for variety, the dishes of every day left out. */
export function tastes(world: World, plan: WeekPlan): number {
  const { recipes, people } = world.week;
  const personById = new Map(people.map((person) => [person.id, person]));
  const mealsOf = new Map<Id, WeekPlan['meals']>();
  for (const meal of plan.meals)
    if (meal.kind === 'batch' && meal.batchId !== undefined)
      mealsOf.set(meal.batchId, [...(mealsOf.get(meal.batchId) ?? []), meal]);
  let cents = 0;
  const places = new Map<Id, Set<string>>();
  const mains = new Map<Id, number>();
  const cuisines = new Map<string, number>();
  for (const batch of plan.batches) {
    const recipe = potOf(recipes, batch);
    const meals = mealsOf.get(batch.id) ?? [];
    if (!recipe || meals.length === 0) continue;
    if (meals.every((meal) => isUsual(meal, recipe, personById.get(meal.personId)))) continue;
    const { slot } = meals[0]!;
    const isSmall = meals.every((meal) => meal.slot === 'breakfast' || meal.slot === 'snack');
    // The same breakfast on two days in a row is one place, also if it is made twice.
    const day = Math.min(...meals.map((meal) => world.dayOf(meal.date)));
    const place = isSmall ? `${slot}|${Math.floor(day / 2)}` : batch.id;
    const dish = dishId(recipe);
    const known = places.get(dish) ?? new Set<string>();
    if (!known.has(place)) cents += tasteOf(recipe, world) + (known.size > 0 ? REPEATED : 0);
    places.set(dish, known.add(place));
    const main = mainOf(recipe, world);
    mains.set(main, (mains.get(main) ?? 0) + 1);
    if (meals.some((meal) => meal.slot === 'dinner'))
      cuisines.set(recipe.cuisine, (cuisines.get(recipe.cuisine) ?? 0) + 1);
  }
  for (const count of mains.values()) cents += SAME_MAIN.cents * Math.max(0, count - SAME_MAIN.free);
  for (const count of cuisines.values()) cents += SAME_CUISINE.cents * Math.max(0, count - SAME_CUISINE.free);
  return cents;
}
