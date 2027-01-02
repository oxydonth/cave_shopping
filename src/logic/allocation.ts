// Which stock serves which meal, what has to be bought, and what must go into the freezer for it.
// Rules: docs/plans/WP-4.md, section 5, "allocate, list and freezing".
import { addDays } from '../domain/dates.ts';
import type { DateStr, Id, Ingredient, Meal, Need, Recipe, StockItem, WeekPlan } from '../domain/types.ts';
import { daysBetween } from './days.ts';
import { isKnown } from './fixed.ts';
import { THAWED_DAYS, WEEK_DAYS } from './limits.ts';
import { getIngredient, itemsForMeals } from './nutrition.ts';
import { choosePacks, isLoose, packsTotal } from './packs.ts';
import { freezerSpace, isFrozenGoods } from './place.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;

const EPSILON = 1e-6;
const sumGrams = (uses: readonly { grams: number }[]) => uses.reduce((sum, use) => sum + use.grams, 0);

/** Days are counted from `today`. */
export interface Use {
  ingredientId: Id;
  batchId: Id;
  planIndex: number;
  /** Belongs to the plan that is asked about, not to one in `open`. */
  own: boolean;
  /** The day of cooking; today for a batch that is cooked now. */
  day: number;
  date: DateStr;
  /** Bought weight. */
  grams: number;
  raw: boolean;
  /** Eaten raw, added on the plate, no raw animal food: may be bought on the day, or left out. */
  garnish: boolean;
  /** For the dinner of the week's last day, which is the next regular shopping day. */
  lastDinner: boolean;
  /** Would not keep unfrozen until that dinner, so it is bought on the trip of that day. */
  nextTrip: boolean;
  noFreeze: boolean;
}
export interface Taken {
  stockId: Id;
  use: Use;
  grams: number;
  freeze: boolean;
}

/**
 * How food bought raw or cooked `days` before its use gets there: as it is, through the freezer,
 * bought fresh as a garnish, or not at all.
 */
export type Keeping = 'fresh' | 'freeze' | 'garnish' | 'no';
export function keeping(ingredient: Ingredient, raw: boolean, garnish: boolean, days: number): Keeping {
  if (days < 0) return 'no';
  if (days <= ingredient.keepsDays.closed) return 'fresh';
  if (!raw && (ingredient.keepsDays.frozen ?? -1) >= days) return 'freeze';
  return garnish ? 'garnish' : 'no';
}

// ---------------------------------------------------------------- what the plans use

/**
 * What the next trip can bring is served last, else it would take food from meals before it. On the day
 * itself it comes in its turn, as when it is cooked; otherwise the list would count on other packs.
 */
const servedLast = (use: Use): number => (use.nextTrip && use.day > 0 ? 1 : 0);

export function collectUses(
  plans: readonly WeekPlan[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  shoppingDays: readonly number[],
  batchId?: Id,
): Use[] {
  const uses: Use[] = [];
  plans.forEach((plan, planIndex) => {
    const own = planIndex === plans.length - 1;
    const lastDay = addDays(plan.weekStart, WEEK_DAYS - 1);
    const mealsOf = new Map<Id, Meal[]>(plan.batches.map((batch) => [batch.id, []]));
    for (const meal of plan.meals)
      if (meal.kind === 'batch' && meal.batchId !== undefined) mealsOf.get(meal.batchId)?.push(meal);
    for (const batch of plan.batches) {
      const cookedNow = own && batch.id === batchId;
      if (!cookedNow && (batch.cooked || batch.cookDate < today)) continue;
      // `unknownDishes` names it.
      if (!isKnown({ recipes, ingredients }, batch)) continue;
      const meals = mealsOf.get(batch.id)!;
      const guests = plan.guests.filter((guest) => guest.batchId === batch.id);
      const lastDinner =
        !cookedNow &&
        batch.cookDate === lastDay &&
        meals.length > 0 &&
        meals.every((meal) => meal.slot === 'dinner');
      const day = cookedNow ? 0 : daysBetween(today, batch.cookDate);

      const rows: Use[] = [];
      for (const item of itemsForMeals(batch, meals, guests, recipes, ingredients)) {
        const ingredient = getIngredient(ingredients, item.ingredientId);
        const grams = item.grams / ingredient.edibleShare;
        if (grams <= EPSILON) continue;
        const raw = !!item.raw;
        const garnish = raw && !!item.plate && !ingredient.rawAnimal;
        const same = rows.find(
          (use) => use.ingredientId === item.ingredientId && use.raw === raw && use.garnish === garnish,
        );
        if (same) {
          same.grams += grams;
          continue;
        }
        const nextTrip =
          lastDinner && keeping(ingredient, raw, garnish, day - shoppingDays[planIndex]!) !== 'fresh';
        rows.push({
          ingredientId: item.ingredientId,
          batchId: batch.id,
          planIndex,
          own,
          day,
          date: cookedNow ? today : batch.cookDate,
          grams,
          raw,
          garnish,
          lastDinner,
          nextTrip,
          noFreeze: false,
        });
      }
      uses.push(...rows);
    }
  });
  const isNow = (use: Use) => (use.own && use.batchId === batchId ? 0 : 1);
  return uses.sort(
    (a, b) =>
      servedLast(a) - servedLast(b) ||
      a.day - b.day ||
      isNow(a) - isNow(b) ||
      a.planIndex - b.planIndex ||
      (a.batchId < b.batchId ? -1 : a.batchId > b.batchId ? 1 : 0) ||
      Number(b.raw) - Number(a.raw),
  );
}

// ---------------------------------------------------------------- one ingredient against its stock

interface Pack {
  id: Id;
  grams: number;
  opened: boolean;
  /** Last day it is good; Infinity if it has no date. */
  until: number;
  inFreezer: boolean;
  thawed: boolean;
  /** First day it is there. */
  from: number;
}
/**
 * By what they are, never by id or position: ids are given after the list was written, and the
 * answer must be the same before and after. Packs that are equal here are interchangeable.
 */
const inOrder = (packs: readonly Pack[]): Pack[] =>
  [...packs].sort(
    (a, b) =>
      (a.until === b.until ? 0 : a.until - b.until) ||
      a.grams - b.grams ||
      Number(a.inFreezer) - Number(b.inFreezer) ||
      Number(a.thawed) - Number(b.thawed) ||
      Number(a.opened) - Number(b.opened),
  );
interface Served {
  taken: Taken[];
  unserved: Use[];
  short: number;
  /** The part of it that no next trip can bring in time. */
  urgent: number;
  frozen: number;
  left: number[];
  /** Last day of the rest of packs that are divided for the freezer; undefined for all others. */
  restUntil: (number | undefined)[];
}
/** In which order the uses are served, and with what first. */
interface Order {
  /** Uses eaten raw before all others, since frozen food is no use to them. */
  rawFirst?: true;
  /** What can still be frozen last, so that it is there for later days. */
  keepFreezable?: true;
  /** Frozen and thawed food before fresh food. */
  frozenFirst?: true;
  /**
   * Among equal ends: the smallest, or the largest that is used up, or simply the largest; else the
   * smallest that is enough.
   */
  size?: 'small' | 'large' | 'largest';
  /** Dates after the last use do not matter; else the older of two frozen portions comes first. */
  onlyNearDates?: true;
  /** Frozen portions that make exactly one dish are kept for it, the latest dish first. */
  keepPortions?: true;
  /** Packs that single uses begin with, by position. */
  begin?: ReadonlyMap<Use, number>;
}
const ANY_FROZEN: readonly Order[] = [{ onlyNearDates: true }, { onlyNearDates: true, size: 'large' }];
/** The first one is right unless something is short or has to be frozen. */
const ORDERS: readonly Order[] = [
  {},
  { rawFirst: true },
  { keepFreezable: true },
  { keepFreezable: true, frozenFirst: true },
  { keepFreezable: true, rawFirst: true },
  { size: 'small' },
  { size: 'large' },
  ...ANY_FROZEN,
  { keepPortions: true },
  { keepPortions: true, keepFreezable: true },
  // So that a small pack stays closed for a later day.
  { size: 'largest' },
];

/** Beyond that many portions, and that many steps, the search for exact sums stops. */
const MOST_PORTIONS = 14;
const MOST_STEPS = 4000;

interface Portion {
  at: number;
  grams: number;
  until: number;
}
/** All sets of `portions` that make exactly `grams`, as bits, the smallest sets first. */
function exactSets(portions: readonly Portion[], grams: number, day: number): number[] {
  const some = portions.slice(0, MOST_PORTIONS);
  const found: { bits: number; count: number }[] = [];
  const search = (next: number, missing: number, bits: number, count: number): void => {
    if (Math.abs(missing) <= EPSILON) found.push({ bits, count });
    else if (missing > 0)
      for (let n = next; n < some.length; n++)
        if (some[n]!.until >= day) search(n + 1, missing - some[n]!.grams, bits | (1 << n), count + 1);
  };
  search(0, grams, 0, 0);
  return found.sort((a, b) => a.count - b.count).map(({ bits }) => bits);
}

/** Gives as many dishes as possible the frozen portions that make exactly their amount. */
function portionsFor(uses: readonly Use[], portions: readonly Portion[]): Map<number, Use> {
  const wanted = uses
    .map((use) => ({ use, sets: use.raw ? [] : exactSets(portions, use.grams, use.day) }))
    .filter(({ sets }) => sets.length > 0)
    .sort((a, b) => a.sets.length - b.sets.length);
  let best: { use: Use; bits: number }[] = [];
  let steps = 0;
  const assign = (next: number, taken: number, chosen: { use: Use; bits: number }[]): void => {
    if (chosen.length > best.length) best = chosen;
    if (chosen.length + wanted.length - next <= best.length || ++steps > MOST_STEPS) return;
    const { use, sets } = wanted[next]!;
    for (const bits of sets)
      if ((bits & taken) === 0) assign(next + 1, taken | bits, [...chosen, { use, bits }]);
    assign(next + 1, taken, chosen);
  };
  assign(0, 0, []);
  const result = new Map<number, Use>();
  for (const { use, bits } of best)
    portions.forEach(({ at }, n) => {
      if (n < MOST_PORTIONS && bits & (1 << n)) result.set(at, use);
    });
  return result;
}

function serve(
  ingredient: Ingredient,
  uses: readonly Use[],
  packs: readonly Pack[],
  order: Order,
  noFreeze: boolean,
): Served {
  const frozenGoods = isFrozenGoods(ingredient);
  const left = packs.map((pack) => pack.grams);
  const first: (number | undefined)[] = packs.map(() => undefined);
  const last: number[] = packs.map(() => 0);
  // Once begun, a sealed pack or one from the home freezer lasts only so long.
  const begins = packs.map(
    (pack) => !frozenGoods && (pack.inFreezer || (!isLoose(ingredient) && !pack.opened)),
  );
  const span = packs.map((pack) =>
    pack.inFreezer ? Math.min(THAWED_DAYS, ingredient.keepsDays.closed) : ingredient.keepsDays.opened,
  );
  const horizon = order.onlyNearDates ? Math.max(...uses.map((use) => use.day)) : Infinity;
  const until = (at: number) => {
    const begun = first[at];
    return begins[at] && begun !== undefined
      ? Math.min(packs[at]!.until, begun + span[at]!)
      : packs[at]!.until;
  };
  const isGood = (at: number, day: number) => {
    const pack = packs[at]!;
    if (day < pack.from || day > pack.until) return false;
    const begun = first[at];
    if (!begins[at] || begun === undefined) return true;
    return Math.max(last[at]!, day) - Math.min(begun, day) <= span[at]!;
  };
  const cold = packs.map((pack) => pack.thawed || pack.inFreezer);
  const freezable = packs.map(
    (pack) =>
      !noFreeze &&
      ingredient.keepsDays.frozen !== undefined &&
      !pack.thawed &&
      !pack.inFreezer &&
      pack.until < Infinity &&
      pack.until >= 0,
  );

  const taken: Taken[] = [];
  const unserved: Use[] = [];
  let short = 0;
  let urgent = 0;
  let frozen = 0;
  /** The day a pack is divided for the freezer, which opens it: the rest lasts only `opened` from then. */
  const freezingDay = (at: number) => Math.max(0, packs[at]!.from);
  const canBeFrozenFor = (at: number, use: Use) =>
    freezable[at]! &&
    !use.raw &&
    !use.noFreeze &&
    use.day > freezingDay(at) &&
    use.day <= freezingDay(at) + ingredient.keepsDays.frozen!;
  const isOpen = (at: number) =>
    first[at] !== undefined || (packs[at]!.opened && !(packs[at]!.inFreezer && begins[at]!));
  const endsTooLate = (at: number, use: Use) => use.day > freezingDay(at) + span[at]!;
  /** Fresh uses that the opened rest would not reach have to be frozen as well. */
  const canOpen = (at: number) =>
    !begins[at] ||
    last[at]! <= freezingDay(at) + span[at]! ||
    taken.every(
      (one) =>
        one.stockId !== packs[at]!.id ||
        one.freeze ||
        !endsTooLate(at, one.use) ||
        canBeFrozenFor(at, one.use),
    );
  const restUntil: (number | undefined)[] = packs.map(() => undefined);
  const openToFreeze = (at: number) => {
    const day = freezingDay(at);
    restUntil[at] = Math.min(packs[at]!.until, day + span[at]!);
    for (const one of taken) {
      if (one.stockId !== packs[at]!.id || one.freeze || !endsTooLate(at, one.use)) continue;
      one.freeze = true;
      frozen += one.grams;
    }
    first[at] = Math.min(first[at] ?? day, day);
    last[at] = Math.min(Math.max(last[at]!, day), day + span[at]!);
  };
  const keptFor =
    order.keepPortions && !frozenGoods
      ? portionsFor(
          uses,
          packs.flatMap(({ inFreezer, grams, until }, at) => (inFreezer ? [{ at, grams, until }] : [])),
        )
      : new Map<number, Use>();
  const sequence = order.rawFirst
    ? [...uses].sort((a, b) => servedLast(a) - servedLast(b) || Number(b.raw) - Number(a.raw))
    : uses;

  for (const use of sequence) {
    let missing = use.grams;
    const chosen = order.begin?.get(use);
    const isFor = (at: number) => (keptFor.get(at) ?? use) === use;
    // The smallest frozen portion that is enough; if none is, the largest. Food for one dish can also
    // lie there in several portions, then a larger one must not be thawed for it.
    const waste = (at: number) => {
      if (order.size === 'largest') return -left[at]!;
      const isEnough = left[at]! >= missing - EPSILON;
      if (order.size === 'large')
        return isEnough && left[at]! > missing + EPSILON ? 1e9 + left[at]! : -left[at]!;
      return order.size === 'small' || isEnough ? left[at]! : 1e9 - left[at]!;
    };
    const compare = (a: number, b: number): number => {
      const ends = Math.min(until(a), horizon) - Math.min(until(b), horizon);
      return (
        Number(b === chosen) - Number(a === chosen) ||
        Number(keptFor.has(b)) - Number(keptFor.has(a)) ||
        (order.keepFreezable ? Number(freezable[a]) - Number(freezable[b]) : 0) ||
        (order.frozenFirst && !use.raw ? Number(cold[b]) - Number(cold[a]) : 0) ||
        (Number.isNaN(ends) ? 0 : ends) ||
        // An opened pack in the freezer is no more urgent than a closed one.
        Number(isOpen(b)) - Number(isOpen(a)) ||
        // Never by id, see `inOrder`.
        waste(a) - waste(b) ||
        a - b
      );
    };
    const takeWhile = (allowed: (at: number) => boolean, freeze: boolean): void => {
      while (missing > EPSILON) {
        let best = -1;
        for (let at = 0; at < packs.length; at++)
          if (left[at]! > EPSILON && isFor(at) && allowed(at) && (best < 0 || compare(at, best) < 0))
            best = at;
        if (best < 0) return;
        // Food for one dish may lie in the freezer in several portions: thaw just those.
        if (best !== chosen && packs[best]!.inFreezer && !frozenGoods && first[best] === undefined) {
          const portions = packs.flatMap(({ inFreezer, until: ends }, at) =>
            inFreezer && first[at] === undefined && left[at]! > EPSILON && isFor(at) && allowed(at)
              ? [{ at, grams: left[at]!, until: ends }]
              : [],
          );
          const [bits] = exactSets(portions, missing, use.day);
          if (bits) best = portions.find((_, n) => bits & (1 << n))!.at;
        }
        const grams = Math.min(missing, left[best]!);
        left[best]! -= grams;
        missing -= grams;
        if (freeze) {
          frozen += grams;
          if (begins[best]) openToFreeze(best);
        } else {
          first[best] = Math.min(first[best] ?? use.day, use.day);
          last[best] = Math.max(last[best]!, use.day);
        }
        taken.push({ stockId: packs[best]!.id, use, grams, freeze });
      }
    };
    takeWhile((at) => isGood(at, use.day) && (frozenGoods || !(use.raw && cold[at])), false);
    takeWhile((at) => canBeFrozenFor(at, use) && !isGood(at, use.day) && canOpen(at), true);
    if (missing > EPSILON) {
      short += missing;
      if (servedLast(use) === 0) urgent += missing;
      unserved.push({ ...use, grams: missing });
    }
  }
  return { taken, unserved, short, urgent, frozen, left, restUntil };
}

/** How much better `other` is: less short, first of what cannot wait for the next trip, then less freezing. */
const gainOf = (best: Served, other: Served): number =>
  [best.urgent - other.urgent, best.short - other.short, best.frozen - other.frozen].find(
    (difference) => Math.abs(difference) > EPSILON,
  ) ?? 0;

/** More than this many uses times packs are not tried one by one. */
const MOST_PAIRS = 150;

/**
 * If something is short or has to be frozen, other orders are tried; if it is still short, single uses
 * with each pack (`isThorough`). Trial purchases do without that: what the orders can serve, the full
 * search serves as well.
 */
function serveBest(
  ingredient: Ingredient,
  uses: readonly Use[],
  packs: readonly Pack[],
  noFreeze: boolean,
  isThorough: boolean,
): Served {
  let best = serve(ingredient, uses, packs, {}, noFreeze);
  let bestOrder: Order = {};
  const isPerfect = () => best.short <= EPSILON && best.frozen <= EPSILON;
  if (isPerfect() || packs.length === 0) return best;
  const consider = (order: Order): boolean => {
    const other = serve(ingredient, uses, packs, order, noFreeze);
    if (gainOf(best, other) <= 0) return false;
    best = other;
    bestOrder = order;
    return true;
  };
  for (const order of ORDERS.slice(1)) {
    consider(order);
    if (isPerfect()) return best;
  }
  // Nothing helps if all that is good for any of the uses has been used.
  const isUseful = (pack: Pack) => uses.some((use) => use.day >= pack.from && pack.until >= 0);
  const unused = () => packs.reduce((sum, pack, at) => sum + (isUseful(pack) ? best.left[at]! : 0), 0);
  if (!isThorough || uses.length * packs.length > MOST_PAIRS) return best;
  const canImprove = () => best.short > EPSILON && unused() > EPSILON;
  for (let found = true; found && canImprove();) {
    found = false;
    for (const use of uses)
      for (let at = 0; at < packs.length && canImprove(); at++)
        for (const order of [bestOrder, ...ANY_FROZEN.map((more) => ({ ...bestOrder, ...more }))])
          if (consider({ ...order, begin: new Map(order.begin).set(use, at) })) found = true;
  }
  return best;
}

// ---------------------------------------------------------------- buying

const useKey = (use: Use) => `${use.planIndex}|${use.batchId}|${use.raw}|${use.garnish}`;
/** More tries than a week has uses: each adds a pack. */
const MOST_PACKS_ADDED = 60;
/** More packs of one size are bought in bundles, which are opened as a whole: it takes time to try each. */
const MOST_OF_A_SIZE = 50;

/** Enough to serve all of `buyFor`, so that no opened pack ends before its last use. */
function buy(
  ingredient: Ingredient,
  buyFor: readonly Use[],
  allUses: readonly Use[],
  packs: readonly Pack[],
  shoppingDay: number,
  noFreeze: boolean,
  frozenAlready: number,
): { grams: number; frozen: number } {
  const lasting = buyFor.filter((use) => {
    const how = keeping(ingredient, use.raw, use.garnish, use.day - shoppingDay);
    return how === 'fresh' || (how === 'freeze' && !noFreeze && !use.noFreeze);
  });
  // Raw meat that cannot last stays on the list; the validator names it.
  const others = sumGrams(buyFor) - sumGrams(lasting);
  if (lasting.length === 0) return { grams: others, frozen: 0 };

  const wanted = new Set(lasting.map(useKey));
  const lost = new Map(buyFor.filter((use) => !lasting.includes(use)).map((use) => [useKey(use), use.grams]));
  const competing = allUses
    .map((use) => ({ ...use, grams: use.grams - (lost.get(useKey(use)) ?? 0) }))
    .filter((use) => use.grams > EPSILON);
  let grams = sumGrams(lasting);
  let almost: { grams: number; frozen: number } | null = null;
  for (let round = 0; round < MOST_PACKS_ADDED; round++) {
    const bought = choosePacks(grams, ingredient.packs);
    const fresh: Pack[] = [];
    const add = (packGrams: number) =>
      fresh.push({
        id: `~${String(fresh.length).padStart(4, '0')}`,
        grams: packGrams,
        opened: false,
        until: shoppingDay + ingredient.keepsDays.closed,
        inFreezer: isFrozenGoods(ingredient),
        thawed: false,
        from: shoppingDay,
      });
    if (isLoose(ingredient)) add(packsTotal(bought));
    else
      for (const pack of bought) {
        const bundle = Math.ceil(pack.count / MOST_OF_A_SIZE);
        for (let rest = pack.count; rest > 0; rest -= bundle) add(pack.grams * Math.min(bundle, rest));
      }
    const served = serveBest(ingredient, competing, inOrder([...packs, ...fresh]), noFreeze, false);
    if (!served.unserved.some((use) => wanted.has(useKey(use)))) {
      const frozen = Math.max(0, served.frozen - frozenAlready);
      if (served.short <= EPSILON) return { grams: grams + others, frozen };
      // The new uses took something away from the others, which another pack may replace.
      almost ??= { grams: grams + others + served.short, frozen };
    }
    grams = packsTotal(bought) + 1;
  }
  if (almost) return almost;
  // Not reached in any known case. Packs of its own for every use are always enough.
  const each = lasting.map((use) => packsTotal(choosePacks(use.grams, ingredient.packs)));
  const viaFreezer = lasting.filter(
    (use) => keeping(ingredient, use.raw, use.garnish, use.day - shoppingDay) === 'freeze',
  );
  return { grams: each.reduce((sum, one) => sum + one, others), frozen: sumGrams(viaFreezer) };
}

// ---------------------------------------------------------------- all ingredients together

/** What is decided about one ingredient. */
export interface Decision {
  ingredient: Ingredient;
  packs: Pack[];
  served: Served;
  /** All that the plan asked about uses, covered or not. */
  own: Use[];
  /** Own uses, and those taken over from an older plan, that the stock does not cover. */
  unserved: Use[];
  later: Use[];
  now: Use[];
  bought: { grams: number; frozen: number } | null;
  /** Room taken in the freezer, and the part of it that bought frozen goods take. */
  space: number;
  noFreeze: boolean;
}

export interface AllocationInput {
  plan: WeekPlan;
  open: readonly WeekPlan[];
  stock: readonly StockItem[];
  recipes: Recipes;
  ingredients: Ingredients;
  today: DateStr;
  batchId?: Id;
  freezerGrams?: number;
  /** The day the plan's food is bought; null = there is no trip. Default: `plan.shoppingDay`. */
  tripDay?: DateStr | null;
}
export interface Decisions {
  byIngredient: Decision[];
  /** Days from `today` to the trip. */
  shoppingDay: number;
  /** Room in the freezer the plan takes, and what it would take without a limit. */
  space: number;
  wantedSpace: number;
  /** Whether this plan's trip is the one that tops up a speciality item. */
  refills: (one: Decision) => boolean;
}

export function decide(input: AllocationInput): Decisions {
  const { plan, open, stock, recipes, ingredients, today, batchId, freezerGrams = Infinity } = input;
  const plans = [...open, plan];
  const shoppingDays = plans.map((each) => daysBetween(today, each.shoppingDay));
  const trip = input.tripDay === undefined ? plan.shoppingDay : input.tripDay;
  const shoppingDay = trip === null ? Infinity : Math.max(0, daysBetween(today, trip));
  const ownShoppingDay = shoppingDays[plans.length - 1]!;
  if (trip !== null && trip !== plan.shoppingDay) shoppingDays[plans.length - 1] = daysBetween(today, trip);
  const uses = collectUses(plans, recipes, ingredients, today, shoppingDays, batchId);

  const usesOf = new Map<Id, Use[]>();
  for (const use of uses) {
    const list = usesOf.get(use.ingredientId);
    if (list) list.push(use);
    else usesOf.set(use.ingredientId, [use]);
  }
  const packsOf = new Map<Id, Pack[]>();
  for (const item of stock) {
    const ingredient = ingredients.get(item.ingredientId);
    if (!ingredient || !(item.grams > EPSILON)) continue;
    // Raw animal food of unknown age is never planned with.
    if (ingredient.rawAnimal && item.useBy === null) continue;
    const pack: Pack = {
      id: item.id,
      grams: item.grams,
      opened: item.opened,
      until: item.useBy === null ? Infinity : daysBetween(today, item.useBy),
      inFreezer: item.place === 'freezer',
      thawed: !!item.thawed,
      from: -Infinity,
    };
    const list = packsOf.get(item.ingredientId);
    if (list) list.push(pack);
    else packsOf.set(item.ingredientId, [pack]);
  }

  for (const [id, packs] of packsOf) packsOf.set(id, inOrder(packs));

  // The trip for this plan also brings what an older plan still lacks: from the trip on everything,
  // before it only what that plan left for it.
  const takesOver = (use: Use, unserved: readonly Use[], frozenGoods: boolean): boolean => {
    if (use.own || use.day < shoppingDay) return false;
    if (shoppingDays[use.planIndex]! >= ownShoppingDay) return false;
    if (ownShoppingDay <= 0) return true;
    return waitsForNextTrip(use, unserved, frozenGoods);
  };

  // While a dish is cooked nobody can count on freezing the rest: the room may be used up.
  const isCooking = batchId !== undefined;
  const decideOne = (id: Id, isDenied: boolean): Decision => {
    const noFreeze = isDenied || isCooking;
    const ingredient = getIngredient(ingredients, id);
    const frozenGoods = isFrozenGoods(ingredient);
    const all = usesOf.get(id) ?? [];
    const packs = packsOf.get(id) ?? [];
    const served = serveBest(ingredient, all, packs, noFreeze, true);
    const unserved = served.unserved
      .filter((use) => use.own || takesOver(use, served.unserved, frozenGoods))
      .sort((a, b) => a.day - b.day);

    const waits = (use: Use): boolean => {
      if (use.own && waitsForNextTrip(use, served.unserved, frozenGoods)) return true;
      const how = keeping(ingredient, use.raw, use.garnish, use.day - shoppingDay);
      if (how === 'garnish') return true;
      if (ingredient.rawAnimal || frozenGoods) return false;
      return how === 'no' || (how === 'freeze' && (noFreeze || use.noFreeze));
    };
    const later = unserved.filter(waits);
    const now = unserved.filter((use) => !later.includes(use));

    let bought: Decision['bought'] = null;
    if (now.length > 0) {
      // Shares of the other plans that nothing covers are on their own lists, not on this one.
      const missing = new Map(
        served.unserved.filter((use) => !now.includes(use)).map((use) => [useKey(use), use.grams]),
      );
      const competing = all
        .map((use) => ({ ...use, grams: use.grams - (missing.get(useKey(use)) ?? 0) }))
        .filter((use) => use.grams > EPSILON);
      bought = buy(ingredient, now, competing, packs, shoppingDay, noFreeze, served.frozen);
    }
    const frozenPacks = bought && frozenGoods ? packsTotal(choosePacks(bought.grams, ingredient.packs)) : 0;
    const space = freezerSpace(ingredient, served.frozen + (bought?.frozen ?? 0) + frozenPacks);
    return {
      ingredient,
      packs,
      served,
      own: all.filter((use) => use.own),
      unserved,
      later,
      now,
      bought,
      space,
      noFreeze,
    };
  };

  const ids = [...new Set([...usesOf.keys(), ...packsOf.keys()])];
  const total = (all: readonly Decision[]) => all.reduce((sum, one) => sum + one.space, 0);
  let byIngredient = ids.map((id) => decideOne(id, false));
  let space = total(byIngredient);
  let wantedSpace = space;
  if (space > freezerGrams + EPSILON) {
    for (const use of uses) if (use.nextTrip) use.noFreeze = true;
    byIngredient = ids.map((id) => decideOne(id, false));
    space = total(byIngredient);
    wantedSpace = space;
  }
  if (space > freezerGrams + EPSILON) {
    // Bought frozen goods cannot be refused here, the validator names them. Then raw meat, then other
    // food that cannot last otherwise, then freezing that only saves a pack; small amounts first.
    const rank = (one: Decision): number => {
      if (isFrozenGoods(one.ingredient)) return 0;
      if (one.ingredient.rawAnimal) return 1;
      return needsFreezer(one, shoppingDay) ? 2 : 3;
    };
    const denied = new Set<Id>();
    let room = freezerGrams;
    const candidates = byIngredient.filter((one) => one.space > 0);
    for (const one of candidates.sort((a, b) => rank(a) - rank(b) || a.space - b.space)) {
      if (rank(one) === 0 || one.space <= room + EPSILON) room -= one.space;
      else denied.add(one.ingredient.id);
    }
    byIngredient = byIngredient.map((one) =>
      denied.has(one.ingredient.id) ? decideOne(one.ingredient.id, true) : one,
    );
    space = total(byIngredient);
  }
  // Of all plans that use it, the next one to be shopped for; if all have been, the last of them.
  const refills = (one: Decision): boolean => {
    const using = [...new Set((usesOf.get(one.ingredient.id) ?? []).map((use) => use.planIndex))];
    const rank = (index: number): number => {
      const day = shoppingDays[index]!;
      return day >= 0 ? day : 1e6 - day;
    };
    const own = plans.length - 1;
    return using.every(
      (index) => rank(own) < rank(index) || (rank(own) === rank(index) && plans[own]!.id <= plans[index]!.id),
    );
  };
  return { byIngredient, shoppingDay, space, wantedSpace, refills };
}

/**
 * For the dinner on the next regular shopping day: what would not keep until then, and packs of
 * frozen goods that only this dinner uses, are bought on that day's trip.
 */
export function waitsForNextTrip(use: Use, unserved: readonly Use[], frozenGoods: boolean): boolean {
  if (!use.lastDinner) return false;
  if (use.nextTrip) return true;
  return frozenGoods && unserved.every((other) => other.planIndex !== use.planIndex || other.lastDinner);
}

/** Whether a use can be served by what is bought only through the freezer. */
export const needsFreezer = (one: Decision, shoppingDay: number): boolean =>
  one.unserved.some(
    (use) => keeping(one.ingredient, use.raw, use.garnish, use.day - shoppingDay) === 'freeze',
  );

// ---------------------------------------------------------------- the refill of speciality items

/** What to add so that as much remains as this week uses; null if enough is left. */
export function refillOf(one: Decision): Need | null {
  const uses = one.own;
  if (!one.ingredient.stockUp || uses.length === 0) return null;
  const weekly = sumGrams(uses);
  const atHome = one.packs.reduce((sum, pack, at) => sum + (pack.until >= 0 ? one.served.left[at]! : 0), 0);
  const surplus = one.bought
    ? packsTotal(choosePacks(one.bought.grams, one.ingredient.packs)) - sumGrams(one.now)
    : 0;
  const lacking = weekly - atHome - surplus;
  if (lacking <= EPSILON) return null;
  const [first] = [...uses].sort((a, b) => a.day - b.day);
  return { ingredientId: one.ingredient.id, grams: lacking, firstUse: first!.date, refill: true };
}
