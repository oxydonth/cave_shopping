// Which stock serves which meal, what has to be bought, and what must go into the freezer for it.
// Rules: docs/plans/WP-4.md, section 5, "allocate, list and freezing".
import { addDays } from '../domain/dates.ts';
import type { DateStr, Id, Ingredient, Meal, Need, Recipe, StockItem, WeekPlan } from '../domain/types.ts';
import { daysBetween } from './days.ts';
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
interface Served {
  taken: Taken[];
  unserved: Use[];
  short: number;
  /** The part of it that no next trip can bring in time. */
  urgent: number;
  frozen: number;
  left: number[];
}
type Order = 'dates' | 'keepFreezable' | 'frozenFirst' | 'rawFirst' | 'smallPortions';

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
  const sequence =
    order === 'rawFirst'
      ? [...uses].sort((a, b) => servedLast(a) - servedLast(b) || Number(b.raw) - Number(a.raw))
      : uses;

  for (const use of sequence) {
    let missing = use.grams;
    // The smallest frozen portion that is enough; if none is, the largest. Food for one dish can also
    // lie there in several portions, then a larger one must not be thawed for it.
    const waste = (at: number) =>
      order === 'smallPortions' || left[at]! >= missing - EPSILON ? left[at]! : 1e9 - left[at]!;
    const compare = (a: number, b: number): number => {
      const A = packs[a]!;
      const B = packs[b]!;
      const ends = until(a) - until(b);
      return (
        (order === 'dates' || order === 'smallPortions' ? 0 : Number(freezable[a]) - Number(freezable[b])) ||
        (order === 'frozenFirst' && !use.raw ? Number(cold[b]) - Number(cold[a]) : 0) ||
        (Number.isNaN(ends) ? 0 : ends) ||
        Number(B.opened || first[b] !== undefined) - Number(A.opened || first[a] !== undefined) ||
        (A.inFreezer && B.inFreezer ? waste(a) - waste(b) : 0) ||
        (A.id < B.id ? -1 : 1)
      );
    };
    const takeWhile = (allowed: (at: number) => boolean, freeze: boolean): void => {
      while (missing > EPSILON) {
        let best = -1;
        for (let at = 0; at < packs.length; at++)
          if (left[at]! > EPSILON && allowed(at) && (best < 0 || compare(at, best) < 0)) best = at;
        if (best < 0) return;
        const grams = Math.min(missing, left[best]!);
        left[best]! -= grams;
        missing -= grams;
        if (freeze) frozen += grams;
        else {
          first[best] = Math.min(first[best] ?? use.day, use.day);
          last[best] = Math.max(last[best]!, use.day);
        }
        taken.push({ stockId: packs[best]!.id, use, grams, freeze });
      }
    };
    takeWhile((at) => isGood(at, use.day) && (frozenGoods || !(use.raw && cold[at])), false);
    if (!use.raw && !use.noFreeze)
      takeWhile(
        (at) =>
          freezable[at]! &&
          !isGood(at, use.day) &&
          use.day > Math.max(0, packs[at]!.from) &&
          use.day <= Math.max(0, packs[at]!.from) + ingredient.keepsDays.frozen!,
        true,
      );
    if (missing > EPSILON) {
      short += missing;
      if (servedLast(use) === 0) urgent += missing;
      unserved.push({ ...use, grams: missing });
    }
  }
  return { taken, unserved, short, urgent, frozen, left };
}

/**
 * If something is short, other orders are tried; the smallest shortage wins, first of what cannot wait
 * for the next trip, then the least freezing. */
function serveBest(
  ingredient: Ingredient,
  uses: readonly Use[],
  packs: readonly Pack[],
  noFreeze: boolean,
): Served {
  let best = serve(ingredient, uses, packs, 'dates', noFreeze);
  if (best.unserved.length === 0 || packs.length === 0) return best;
  for (const order of ['keepFreezable', 'frozenFirst', 'rawFirst', 'smallPortions'] as const) {
    const other = serve(ingredient, uses, packs, order, noFreeze);
    const gain =
      [best.urgent - other.urgent, best.short - other.short, best.frozen - other.frozen].find(
        (difference) => Math.abs(difference) > EPSILON,
      ) ?? 0;
    if (gain > 0) best = other;
  }
  return best;
}

// ---------------------------------------------------------------- buying

const useKey = (use: Use) => `${use.planIndex}|${use.batchId}|${use.raw}|${use.garnish}`;
/** More tries than a week has uses: each adds a pack. */
const MOST_PACKS_ADDED = 60;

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
    else for (const pack of bought) for (let n = 0; n < pack.count; n++) add(pack.grams);
    const served = serveBest(ingredient, competing, [...packs, ...fresh], noFreeze);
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
interface Decision {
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

  // The trip for this plan also brings what an older plan still lacks: from the trip on everything,
  // before it only what that plan left for it.
  const takesOver = (use: Use, unserved: readonly Use[], frozenGoods: boolean): boolean => {
    if (use.own || use.day < shoppingDay) return false;
    if (shoppingDays[use.planIndex]! >= ownShoppingDay) return false;
    if (ownShoppingDay <= 0) return true;
    return waitsForNextTrip(use, unserved, frozenGoods);
  };

  const decideOne = (id: Id, noFreeze: boolean): Decision => {
    const ingredient = getIngredient(ingredients, id);
    const frozenGoods = isFrozenGoods(ingredient);
    const all = usesOf.get(id) ?? [];
    const packs = packsOf.get(id) ?? [];
    const served = serveBest(ingredient, all, packs, noFreeze);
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
  return { byIngredient, shoppingDay, space, wantedSpace };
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
