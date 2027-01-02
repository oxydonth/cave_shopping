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
import {
  decide,
  keeping,
  refillOf,
  waitsForNextTrip,
  type Decision,
  type Keeping,
  type Use,
} from '../logic/allocation.ts';
import { daysBetween } from '../logic/days.ts';
import { isUsual } from '../logic/fixed.ts';
import { dishId } from '../logic/nutrition.ts';
import { isLoose } from '../logic/packs.ts';
import { freezerSpace, isFrozenGoods } from '../logic/place.ts';
import { potOf } from '../logic/pot.ts';
import { stockAfterCooking } from '../logic/stock.ts';
import { ON_THE_DAY, REPEATED, SAME_CUISINE, SAME_MAIN } from './limits.ts';
import { mainOf, tasteOf } from './model.ts';
import { bestThrough, coverOf, daysOf, type Cover, type Days } from './packs.ts';
import { lossOf, lotOf, placeOf, type Food, type World } from './world.ts';

const EPSILON = 1e-6;
/** Each round buys more of what is still missing; what one food takes from another may need several. */
const ROUNDS = 8;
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
  /** Why the week cannot be bought like this. Warnings name what a kept dish lacks; it is cooked anyway. */
  problems: Problem[];
};

interface Purchase {
  shop: number;
  cover: Cover;
  worth: number;
}
/** What one food needs from the shop, and what is bought for it. */
interface Basket extends Purchase {
  food: Food;
  needed: number;
  firstUse: DateStr;
  items: StockItem[];
  /** The uses it was bought for. */
  asked: ReadonlySet<string>;
}

const keyOf = (use: Use): string => `${use.planIndex}|${use.batchId}|${use.raw}|${use.garnish}`;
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
  const batchOf = new Map(plan.batches.map((batch) => [batch.id, batch]));
  const baskets = new Map<Id, Basket>();

  // ---------------------------------------------------------------- the kitchen on the day of the trip
  const { stock: atTrip, room: roomBefore } = stockOn(world, own, start, first.byIngredient);
  const goodsRoom = (): number =>
    sum(
      [...baskets.values()].map(({ food, items }) =>
        food.isFrozenGoods ? food.room * sum(items.map((item) => item.grams)) : 0,
      ),
    );
  const ask = () =>
    decide({
      ...common,
      stock: [...atTrip, ...[...baskets.values()].flatMap((basket) => basket.items)],
      today: start,
      freezerGrams: Math.max(0, freezerGrams - roomBefore - goodsRoom()),
      tripDay: trip,
    });
  /** Who gets what from the kitchen; asked again after each purchase. */
  let now = start > today ? ask() : first;

  // ---------------------------------------------------------------- what nobody has provided for yet
  /** What other plans lack already, whatever is bought here. */
  const lackedBefore = new Map<string, number>();
  for (const { ingredient, served } of now.byIngredient)
    for (const use of served.unserved)
      if (!use.own) lackedBefore.set(`${ingredient.id}|${keyOf(use)}`, use.grams);

  const howFor = ({ ingredient }: Decision, use: Use): Keeping =>
    keeping(ingredient, use.raw, use.garnish, daysBetween(start, use.date));
  const isRefused = (one: Decision, use: Use): boolean =>
    howFor(one, use) === 'freeze' && (one.noFreeze || use.noFreeze);
  /** Rightly left for later: for the next trip, a garnish for the day, or what nobody chose here. */
  const mayWait = (one: Decision, use: Use): boolean => {
    const { ingredient, served } = one;
    const isGoods = isFrozenGoods(ingredient);
    if (waitsForNextTrip(use, served.unserved, isGoods)) return true;
    const how = howFor(one, use);
    if (how === 'garnish') return true;
    if (ingredient.rawAnimal || isGoods || !kept.has(use.batchId)) return false;
    return how === 'no' || (isRefused(one, use) && isOfEveryDay(world, plan, use.batchId));
  };
  /**
   * The one place that says what is missing. Every use is served from the kitchen, or named as food for
   * later or for the other list, or it is in here. Another plan must not lose what it had.
   */
  const missingIn = (one: Decision): Use[] => {
    const { ingredient, served, now: taken } = one;
    const open = served.unserved.flatMap((use) => {
      if (use.own) return mayWait(one, use) ? [] : [use];
      if (taken.some((other) => keyOf(other) === keyOf(use))) return [use];
      const grams = use.grams - (lackedBefore.get(`${ingredient.id}|${keyOf(use)}`) ?? 0);
      return grams > EPSILON ? [{ ...use, grams }] : [];
    });
    return sum(open.map((use) => use.grams)) > EPSILON ? open : [];
  };
  const usedBy = new Map(first.byIngredient.map((one) => [one.ingredient.id, one.own]));
  /**
   * A speciality item is on its own list if it is agreed, or if only dishes that the household chose use
   * it. A new dish must not take the rest of it from one of those.
   */
  const isListed = ({ ingredient }: Decision): boolean =>
    ingredient.stockUp &&
    (foodOf(ingredient.id).special === 'agreed' ||
      (usedBy.get(ingredient.id) ?? []).every((use) => kept.has(use.batchId)));

  // ---------------------------------------------------------------- buying
  const extras = new Map<Id, { date: DateStr; grams: number }[]>();
  if (shops.length > 0)
    for (const { ingredientId, grams, date } of world.carried)
      extras.set(ingredientId, [...(extras.get(ingredientId) ?? []), { date, grams }]);
  else if (trip !== null)
    for (const { ingredientId } of world.carried)
      problems.push({ code: 'notSold', severity: 'error', ingredientId });

  /** The packs for a need, in the shop where they cost least; null if nobody sells enough. */
  function choose(food: Food, days: Days, atLeast: number): Purchase | null {
    let best: Purchase | null = null;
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
      best = { shop, cover: coverOf(found, food.goods, asked), worth: Math.min(food.goods.worth, ...prices) };
    }
    return best;
  }
  /** The packs as they lie in the kitchen after the trip. */
  function packsAt({ ingredient }: Food, cover: Cover): StockItem[] {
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
  /**
   * Buys for these uses, on top of what the packs in the basket serve already. False if no other packs
   * are to be had.
   */
  function buy(id: Id, one: Decision | undefined, missing: readonly Use[]): boolean {
    const food = foodOf(id);
    if (food.special === 'refused') return false;
    const before = baskets.get(id);
    const inBasket = new Set(before?.items.map((item) => item.id));
    const served = (one?.served.taken ?? []).filter((taken) => inBasket.has(taken.stockId));
    const uses = [
      // Food for the freezer is taken out of its pack on the day of the trip.
      ...served.map(({ use, grams }) => ({ use, grams })),
      ...missing.map((use) => ({ use, grams: use.grams })),
    ].map(({ use, grams }) => ({
      key: keyOf(use),
      date: one && howFor(one, use) === 'freeze' ? start : use.date,
      grams,
    }));
    const dated = [...uses, ...(extras.get(id) ?? [])];
    const needed = sum(dated.map((use) => use.grams));
    const weight = sum(before?.items.map((item) => item.grams) ?? []);
    // If the packs hold enough and do not last, one more is needed.
    const found = choose(food, daysOf(dated, needed), Math.max(needed, before ? weight + 1 : 0));
    if (!found) return false;
    baskets.set(id, {
      ...found,
      food,
      needed: before ? Math.max(needed, before.needed) : needed,
      firstUse: dated.map((use) => use.date).sort()[0]!,
      items: packsAt(food, found.cover),
      asked: new Set([...(before?.asked ?? []), ...uses.map((use) => use.key)]),
    });
    return true;
  }

  /** What the caller carries over must be left in the packs; no plan here knows of it. */
  function lacksExtra(id: Id): boolean {
    const items = baskets.get(id)?.items ?? [];
    const ids = new Set(items.map((item) => item.id));
    const taken = now.byIngredient
      .filter((one) => one.ingredient.id === id)
      .flatMap((one) => one.served.taken)
      .filter((one) => ids.has(one.stockId));
    const left = sum(items.map((item) => item.grams)) - sum(taken.map((one) => one.grams));
    return left < sum((extras.get(id) ?? []).map((one) => one.grams)) - EPSILON;
  }

  for (let round = 0; round < ROUNDS; round++) {
    let isMore = false;
    const open = new Map<Id, { one?: Decision; uses: Use[] }>();
    for (const id of extras.keys())
      if (lacksExtra(id)) {
        const one = now.byIngredient.find(({ ingredient }) => ingredient.id === id);
        open.set(id, { ...(one && { one }), uses: [] });
      }
    for (const one of now.byIngredient) {
      const uses = missingIn(one);
      // What does not last even if it is bought now is no help: then the week is not possible.
      const buyable = uses.filter((use) => {
        const how = howFor(one, use);
        return how === 'fresh' || (how === 'freeze' && !isRefused(one, use));
      });
      if (buyable.length > 0 && !isListed(one)) open.set(one.ingredient.id, { one, uses: buyable });
    }
    if (shops.length > 0) for (const [id, { one, uses }] of open) if (buy(id, one, uses)) isMore = true;
    if (!isMore) break;
    now = ask();
  }

  // ---------------------------------------------------------------- what could not be provided
  const stockUp: Need[] = [];
  const nameOf = (use: Use) => {
    const batch = use.own ? batchOf.get(use.batchId) : undefined;
    return {
      severity: 'error' as const,
      ingredientId: use.ingredientId,
      date: use.date,
      ...(batch && { batchId: batch.id, recipeId: batch.recipeId }),
    };
  };
  // Until the trip there is only what is at home.
  for (const { ingredient, served } of first.byIngredient)
    for (const use of served.unserved)
      if (use.own && use.date < start && use.grams > EPSILON) {
        const severity = kept.has(use.batchId) && !ingredient.rawAnimal ? 'warning' : 'error';
        problems.push({ ...nameOf(use), code: 'shopsClosed', severity });
      }
  for (const id of extras.keys())
    if (!baskets.has(id) || lacksExtra(id))
      problems.push({ code: 'notSold', severity: 'error', ingredientId: id });
  for (const one of now.byIngredient) {
    const uses = missingIn(one);
    if (uses.length === 0) continue;
    const { ingredient } = one;
    if (isListed(one)) {
      const grams = sum(uses.map((use) => use.grams));
      const firstUse = uses.map((use) => use.date).sort()[0]!;
      stockUp.push({ ingredientId: ingredient.id, grams, firstUse });
      continue;
    }
    const { special, units } = foodOf(ingredient.id);
    const isSold = special === null && shops.some((shop) => units[shop]!.length > 0);
    const codeOf = (use: Use): Problem['code'] => {
      if (isRefused(one, use)) return 'freezerFull';
      if (trip !== null && howFor(one, use) === 'no') return 'notFresh';
      if (!isSold) return 'notSold';
      // Only packs that are too large for the freezer, or packs that end too early one after another.
      return isFrozenGoods(ingredient) ? 'freezerFull' : 'notFresh';
    };
    // Once for each food is enough to know what is wrong with the week.
    const codes = new Map<Problem['code'], Use>();
    for (const use of uses) if (!codes.has(codeOf(use))) codes.set(codeOf(use), use);
    for (const [code, use] of codes) problems.push({ code, ...nameOf(use) });
  }
  for (const one of first.byIngredient) {
    const refill = first.refills(one) ? refillOf(one) : null;
    const isThere = stockUp.some(({ ingredientId }) => ingredientId === one.ingredient.id);
    if (refill && one.now.length === 0 && !isThere && !baskets.has(one.ingredient.id)) stockUp.push(refill);
  }
  const freezerUsed = roomBefore + now.space + goodsRoom();
  if (freezerUsed > freezerGrams + EPSILON)
    problems.push({ code: 'freezerFull', severity: 'error', actual: freezerUsed, limit: freezerGrams });

  // ---------------------------------------------------------------- what is left, and what comes later
  const decisionOf = new Map(now.byIngredient.map((one) => [one.ingredient.id, one]));
  const uses: Priced['uses'] = [];
  const boughtFor = new Map<Id, Set<Id>>();
  const toCheck = new Set<Id>();
  const itemOf = new Map(input.stock.map((item) => [item.id, item]));
  const laterUses: Use[] = [];
  const takeFromHome = (item: StockItem, { batchId }: Use, grams: number): void => {
    uses.push({ stockId: item.id, ingredientId: item.ingredientId, batchId, grams });
    if (item.level !== 'exact') toCheck.add(item.id);
  };
  // What is cooked before the trip comes from home.
  for (const { served } of first.byIngredient)
    for (const { stockId, use, grams } of served.taken)
      if (use.own && use.date < start) takeFromHome(itemOf.get(stockId)!, use, grams);
  for (const one of now.byIngredient) {
    for (const use of one.served.unserved) if (use.own && mayWait(one, use)) laterUses.push(use);
    for (const { stockId, use, grams } of one.served.taken) {
      if (!use.own) continue;
      const item = itemOf.get(stockId.replace(FROZEN, ''));
      if (item) takeFromHome(item, use, grams);
      else {
        const { id } = one.ingredient;
        boughtFor.set(id, (boughtFor.get(id) ?? new Set()).add(use.batchId));
      }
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
  for (const { food, shop, cover, worth, items, needed, firstUse, asked } of baskets.values()) {
    const { ingredient, goods } = food;
    const decision = decisionOf.get(ingredient.id);
    let left = sum(items.map((item) => item.grams));
    let keeps = 0;
    for (const item of items) {
      const taken = sum(
        (decision?.served.taken ?? [])
          .filter((one) => one.stockId === item.id && (one.use.own || asked.has(keyOf(one.use))))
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

/** A dish that somebody eats every day: what does not keep for it is bought on the day. */
function isOfEveryDay({ week }: World, plan: WeekPlan, batchId: Id): boolean {
  const batch = plan.batches.find((one) => one.id === batchId);
  const recipe = batch && potOf(week.recipes, batch);
  const meals = plan.meals.filter((meal) => meal.batchId === batchId);
  if (!recipe || meals.length === 0) return false;
  return meals.every((meal) =>
    isUsual(
      meal,
      recipe,
      week.people.find((one) => one.id === meal.personId),
    ),
  );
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
    const isSmall = meals.every((meal) => meal.slot === 'breakfast' || meal.slot === 'snack');
    // The same breakfast on two days in a row is one place, also if it is made twice. Made for breakfast and
    // for a snack, a dish has a place in both.
    const days = Math.floor(Math.min(...meals.map((meal) => world.dayOf(meal.date))) / 2);
    const own = isSmall ? new Set(meals.map((meal) => `${meal.slot}|${days}`)) : [batch.id];
    const dish = dishId(recipe);
    const known = places.get(dish) ?? new Set<string>();
    for (const place of own) {
      if (!known.has(place)) cents += tasteOf(recipe, world) + (known.size > 0 ? REPEATED : 0);
      known.add(place);
    }
    places.set(dish, known);
    const main = mainOf(recipe, world);
    mains.set(main, (mains.get(main) ?? 0) + 1);
    if (meals.some((meal) => meal.slot === 'dinner'))
      cuisines.set(recipe.cuisine, (cuisines.get(recipe.cuisine) ?? 0) + 1);
  }
  for (const count of mains.values()) cents += SAME_MAIN.cents * Math.max(0, count - SAME_MAIN.free);
  for (const count of cuisines.values()) cents += SAME_CUISINE.cents * Math.max(0, count - SAME_CUISINE.free);
  return cents;
}
