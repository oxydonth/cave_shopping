// What the week builder knows about every dish before it chooses: who can eat it, how much of it, and
// on which days its food is still good. Nothing here prefers one dish to another, see score.ts.
import { addDays, weekday } from '../../domain/dates.ts';
import type { Batch, GuestMeal, Id, Ingredient, Meal, Recipe, Slot, WeekInput } from '../../domain/types.ts';
import { keeping } from '../allocation.ts';
import { daysBetween, weekDates } from '../days.ts';
import { canEatFrom, fitFor, withoutFrom } from '../fit.ts';
import { isKnown } from '../fixed.ts';
import {
  BUY_ON_DAY_MAX,
  PLATE_GRAMS,
  PORTION,
  SERVINGS_AT_SCALE_1,
  SLOTS,
  WEEK_DAYS,
  plannedKcal,
} from '../limits.ts';
import {
  batchItems,
  dishId,
  edibleGramsPerPiece,
  mealKey,
  nutrition,
  outKcal,
  rowIsLeftOut,
  sumNutrients,
  type BatchItem,
} from '../nutrition.ts';
import { freezerSpace, isFrozenGoods } from '../place.ts';
import { potOf, potRecipe, recipeFood } from '../pot.ts';
import { allocate } from '../stock.ts';
import { isDue, swapsFor } from '../swaps.ts';
import { isSound } from '../validate.ts';

/** One serving of a dish as one person eats it, without what they leave out. */
export interface Serving {
  fits: boolean;
  /** Items the person goes without. */
  leftOut: number;
  kcal: number;
  protein: number;
  /** Least and most calories the person can be given of it, by slot. */
  min: Record<Slot, number>;
  max: Record<Slot, number>;
}
export interface Dish {
  /** As the pot is made for its eaters, `Batch.swaps` applied. */
  recipe: Recipe;
  /** The same for all versions of an own recipe. */
  id: Id;
  /** By position of the person. */
  servings: Serving[];
  /** The food that brings most of the protein, unless it is bread, oats or the like, and the heaviest
   * vegetable or fruit; all kinds of one food together. */
  mains: string[];
  /** Calories and protein by which rounding to whole pieces can change one meal. */
  slack: { kcal: number; protein: number };
  /** Contains a speciality item that is not at home. */
  lacksSpeciality: boolean;
}
/** A dish of every day, with its fixed amount. */
export interface Usual {
  recipe: Recipe;
  servings: number;
  kcal: number;
  protein: number;
  /** Garnishes the person goes without. */
  without: Id[];
  /** What the person gets of it. */
  eaten: BatchItem[];
}
/** Where the food of a dish comes from if it is cooked on a certain day. */
export interface Supply {
  isFresh: boolean;
  /** Only the freezer is too small for it. */
  isTooMuchToFreeze: boolean;
  /** Raw garnishes to buy on the day itself. */
  garnishes: number;
  /** Room in the freezer for what has to be frozen, at the given scale. */
  freeze: number;
  /** Goods from the frozen aisle to buy, in bought weight. */
  goods: { ingredient: Ingredient; grams: number }[];
  /** Everything that is not at home. */
  toBuy: Ingredient[];
  /** Has food that keeps a few days only, and uses it in time. */
  isShortLived: boolean;
}

const SHORT_LIVED_DAYS = 3;
/** A portion may still become this much smaller; the check says whether it is enough. */
const NEARLY = 0.97;
/** Nobody tires of what comes from here. */
const EVERYDAY_AISLES: ReadonlySet<string> = new Set(['bakery', 'grains', 'breakfast', 'baking']);

export type Kitchen = ReturnType<typeof openKitchen>;

/**
 * `homeFirst`: the food has been bought, so dishes made of what is at home are much better. `gone`: a
 * dish that is not chosen again. It stays in `recipes`, since other plans and pots may still need it.
 */
export function openKitchen(input: WeekInput, homeFirst = false, gone: Id | null = null) {
  const { people, recipes, ingredients, keep, guests } = input;
  const dates = weekDates(input.weekStart);
  const opens = input.nextOpenDay ?? input.today;
  /** Nothing is bought before the trip, nor while the shops are closed. */
  const buyDate = [input.shoppingDay, input.today, opens].sort()[2]!;
  const isClosed = (day: number): boolean => dates[day]! >= input.today && dates[day]! < opens;

  // ---------------------------------------------------------------- what is settled already
  const batchById = new Map(keep.batches.map((batch) => [batch.id, batch]));
  const keptMeals = new Map<string, Meal>();
  for (const meal of keep.meals) keptMeals.set(mealKey(meal), meal);
  const keyOf = (person: number, day: number, slot: Slot) =>
    mealKey({ personId: people[person]!.id, date: dates[day]!, slot });

  /** Whether a dish is still to be found for this meal. */
  const isOpen = (person: number, day: number, slot: Slot): boolean =>
    people[person]!.slotShares[slot] > 0 && !keptMeals.has(keyOf(person, day, slot));
  const openFor = (day: number, slot: Slot): number[] =>
    people.flatMap((_, person) => (isOpen(person, day, slot) ? [person] : []));

  const isKeptBatch = (batch: Batch) => batchById.has(batch.id);
  /** A kept pot that is due may be cooked already: what is in it stays. A new one is still to be made. */
  const isMade = (batch: Batch) => isKeptBatch(batch) && isDue(batch, input.today);
  const needsVersions = people.some((person) => person.lactoseFree);
  /** The dish with the products that these people need. */
  const madeFor = (recipe: Recipe, eaters: readonly number[]): Recipe =>
    needsVersions
      ? potRecipe(
          recipe,
          swapsFor(
            recipe,
            eaters.map((person) => people[person]!),
            ingredients,
          ),
        )
      : recipe;
  const guestsAt = (day: number, slot: Slot): GuestMeal[] =>
    guests.filter((guest) => guest.date === dates[day] && guest.slot === slot);

  /** Calories and protein of a kept meal of fixed amount, or null while its amount is free. */
  const settled = (person: number, day: number, slot: Slot): { kcal: number; protein: number } | null => {
    const meal = keptMeals.get(keyOf(person, day, slot));
    if (!meal || meal.kind === 'skipped') return { kcal: 0, protein: 0 };
    if (meal.kind === 'eatenOut') return { kcal: outKcal(meal, people[person]!), protein: 0 };
    const batch = batchById.get(meal.batchId ?? '');
    if (!batch || meal.share === undefined || !(batch.scale > 0)) return null;
    if (!isKnown({ recipes, ingredients }, batch)) return null;
    const all = nutrition(potOf(recipes, batch)!, batch.scale, ingredients);
    return { kcal: all.kcal * meal.share, protein: all.protein * meal.share };
  };
  // ---------------------------------------------------------------- the food at home
  const freeAfter = (isReserved: (batch: Batch) => boolean) => {
    const reserved = {
      id: input.id,
      weekStart: input.weekStart,
      shoppingDay: input.shoppingDay,
      batches: keep.batches.filter(
        (batch) => batch.scale > 0 && isReserved(batch) && isKnown({ recipes, ingredients }, batch),
      ),
      meals: keep.meals,
      guests: [],
    };
    const options = {
      open: input.open.map((plan) => ({ ...plan, batches: plan.batches.filter(isReserved) })),
    };
    const { free } = allocate(reserved, input.stock, recipes, ingredients, input.today, options);
    const home = new Map<Id, { grams: number; until: number; isCold: boolean }[]>();
    for (const item of free) {
      const found = {
        grams: item.grams,
        until: item.useBy === null ? Infinity : daysBetween(input.weekStart, item.useBy),
        isCold: !!item.thawed || item.place === 'freezer',
      };
      const lots = home.get(item.ingredientId);
      if (lots) lots.push(found);
      else home.set(item.ingredientId, [found]);
    }
    return home;
  };
  const homeLater = freeAfter(() => true);
  /** What this or another plan cooks once the shops are open can be bought: it keeps nothing back. */
  const homeWhileClosed =
    opens > input.today ? freeAfter((batch) => !!batch.cooked || batch.cookDate < opens) : homeLater;
  /** Bought weight at home that is still good on that day. */
  const atHome = (ingredient: Ingredient, day: number, raw: boolean): number =>
    ((isClosed(day) ? homeWhileClosed : homeLater).get(ingredient.id) ?? []).reduce(
      (sum, item) =>
        item.until >= day && !(raw && item.isCold && !isFrozenGoods(ingredient)) ? sum + item.grams : sum,
      0,
    );

  /** The dish somebody eats in this slot every day. With guests everybody shares another one. */
  const usualOf = people.map((person) =>
    Object.fromEntries(
      SLOTS.map((slot) => {
        const usual = slot === 'dinner' ? undefined : person.usual[slot];
        // The newest version of an own recipe.
        const recipe =
          usual &&
          ([...recipes.values()].findLast((one) => dishId(one) === usual.recipeId && !one.retired) ??
            recipes.get(usual.recipeId));
        if (!recipe || !(usual.servings > 0) || !isKnown({ recipes, ingredients }, { recipeId: recipe.id }))
          return [slot, null];
        if (!isSound(recipe, ingredients)) return [slot, null];
        const fit = fitFor(recipe, person, ingredients);
        if (!fit.fits) return [slot, null];
        const { servings } = usual;
        const items = batchItems(recipe, servings / SERVINGS_AT_SCALE_1, ingredients);
        const eaten = items.filter((item) => !rowIsLeftOut(items, item, fit.without));
        const { kcal, protein } = sumNutrients(eaten, ingredients);
        return [slot, { recipe, servings, kcal, protein, without: fit.without, eaten }];
      }),
    ),
  ) as Record<Slot, Usual | null>[];
  const wantedAt = (person: number, day: number, slot: Slot): Usual | null =>
    isOpen(person, day, slot) && guestsAt(day, slot).length === 0 ? usualOf[person]![slot] : null;
  /** One pot for all who have this dish then, so one product. */
  const productIn = (recipe: Recipe, ingredientId: Id, day: number, slot: Slot): Id => {
    if (!needsVersions) return ingredientId;
    const eaters = people.flatMap((_, person) =>
      wantedAt(person, day, slot)?.recipe.id === recipe.id ? [person] : [],
    );
    const row = madeFor(recipe, eaters).items.find((one) => recipeFood(one) === ingredientId);
    return row?.ingredientId ?? ingredientId;
  };
  /** While the shops are closed the dish of every day has to be at home, for all who eat it on all such days. */
  const covered = new Set<string>();
  let taken = new Map<Id, number>();
  dates.forEach((_, day) => {
    if (!isClosed(day)) return;
    for (const slot of SLOTS)
      people.forEach((_, person) => {
        const next = new Map(taken);
        const usual = wantedAt(person, day, slot);
        const isThere = usual?.eaten.every((item) => {
          const { grams, raw } = item;
          const ingredientId = productIn(usual.recipe, item.ingredientId, day, slot);
          const food = ingredients.get(ingredientId)!;
          const all = (next.get(ingredientId) ?? 0) + grams / food.edibleShare;
          next.set(ingredientId, all);
          return atHome(food, day, !!raw) >= all;
        });
        if (!isThere) return;
        taken = next;
        covered.add(keyOf(person, day, slot));
      });
  });
  const usualAt = (person: number, day: number, slot: Slot): Usual | null =>
    isClosed(day) && !covered.has(keyOf(person, day, slot)) ? null : wantedAt(person, day, slot);

  /** What a meal should bring, if the rest of the day is as settled as it is now. */
  const targets = people.map((person, at) =>
    dates.map((_, day) => {
      let left = plannedKcal(person);
      let shares = 0;
      for (const slot of SLOTS) {
        const eaten = isOpen(at, day, slot) ? usualAt(at, day, slot) : settled(at, day, slot);
        if (eaten) left -= eaten.kcal;
        else shares += person.slotShares[slot];
      }
      return Object.fromEntries(
        SLOTS.map((slot) => [slot, Math.max(1, (left * person.slotShares[slot]) / (shares || 1))]),
      ) as Record<Slot, number>;
    }),
  );
  const targetOf = (person: number, day: number, slot: Slot): number => targets[person]![day]![slot];

  // ---------------------------------------------------------------- the dishes
  const servingOf = (recipe: Recipe, at: number, isReady: boolean): Serving => {
    const person = people[at]!;
    const fit = fitFor(recipe, person, ingredients);
    const isStrict = isReady && !!person.lactoseFree;
    const without = isStrict ? withoutFrom(recipe, person, ingredients, true, fit) : fit.without;
    let kcal = 0;
    let protein = 0;
    let weight = 0;
    for (const row of recipe.items) {
      if (row.plate && without.includes(recipeFood(row))) continue;
      const { per100g, cookedFactor = 1 } = ingredients.get(row.ingredientId)!;
      const grams = row.grams / SERVINGS_AT_SCALE_1;
      kcal += (per100g.kcal * grams) / 100;
      protein += (per100g.protein * grams) / 100;
      weight += grams * cookedFactor;
    }
    const min = {} as Record<Slot, number>;
    const max = {} as Record<Slot, number>;
    for (const slot of SLOTS) {
      min[slot] = PORTION[slot].min * kcal;
      max[slot] = kcal * Math.min(PORTION[slot].max, weight > 0 ? PLATE_GRAMS[slot] / weight : Infinity);
    }
    const fits = isStrict ? canEatFrom(recipe, person, ingredients) : fit.fits;
    return { fits, leftOut: without.length, kcal, protein, min, max };
  };
  const usual = new Set(
    people.flatMap((person) => Object.values(person.usual).map(({ recipeId }) => recipeId)),
  );
  const mainsOf = (recipe: Recipe): string[] => {
    const heaviest = (weightOf: (food: Ingredient, grams: number) => number): Ingredient | null => {
      let best: Ingredient | null = null;
      let most = 0;
      for (const { ingredientId, grams } of recipe.items) {
        const weight = weightOf(ingredients.get(ingredientId)!, grams);
        if (weight <= most) continue;
        most = weight;
        best = ingredients.get(ingredientId)!;
      }
      return best;
    };
    const protein = heaviest((food, grams) => food.per100g.protein * grams);
    const fresh = heaviest((food, grams) => (food.aisle === 'produce' ? grams : 0));
    const mains = [protein && !EVERYDAY_AISLES.has(protein.aisle) ? protein : null, fresh];
    return [...new Set(mains.flatMap((food) => (food ? [food.family ?? food.id] : [])))];
  };
  const dishOf = (recipe: Recipe, isReady = false): Dish => {
    const slack = { kcal: 0, protein: 0 };
    let lacksSpeciality = false;
    for (const { ingredientId } of recipe.items) {
      const ingredient = ingredients.get(ingredientId)!;
      const grams = (ingredient.pieceStep ?? 0) * (edibleGramsPerPiece(ingredient) ?? 0);
      slack.kcal += (ingredient.per100g.kcal * grams) / 100;
      slack.protein += (ingredient.per100g.protein * grams) / 100;
      if (ingredient.stockUp && !homeLater.has(ingredientId)) lacksSpeciality = true;
    }
    const servings = people.map((_, person) => servingOf(recipe, person, isReady));
    return { recipe, id: dishId(recipe), servings, mains: mainsOf(recipe), slack, lacksSpeciality };
  };
  const mayServe = (recipe: Recipe): boolean =>
    !recipe.retired &&
    dishId(recipe) !== gone &&
    !recipe.items.some((row) => ingredients.get(row.ingredientId)?.retired) &&
    isKnown({ recipes, ingredients }, { recipeId: recipe.id }) &&
    isSound(recipe, ingredients);
  const isUsualDish = (recipe: Recipe): boolean => usual.has(dishId(recipe)) || usual.has(recipe.id);
  const dishes = [...recipes.values()]
    .filter((recipe) => !isUsualDish(recipe) && mayServe(recipe))
    .map((recipe) => dishOf(recipe));
  /** By what is in the pot: the same dish with other products is another entry. */
  const dishByPot = new Map(dishes.map((dish) => [dish.recipe, dish]));
  const dishMadeOf = (pot: Recipe): Dish => {
    let dish = dishByPot.get(pot);
    if (!dish) dishByPot.set(pot, (dish = dishOf(pot)));
    return dish;
  };
  const dishFor = (dish: Dish, eaters: readonly number[]): Dish =>
    needsVersions ? dishMadeOf(madeFor(dish.recipe, eaters)) : dish;
  /** Every way in which the dish may be made for some of the people. */
  const waysOf = (dish: Dish): readonly Dish[] => {
    if (!needsVersions) return [dish];
    const all = people.map((_, person) => person);
    return [...new Set([dish, dishFor(dish, all), ...all.map((person) => dishFor(dish, [person]))])];
  };
  const readyDishes = new Map<Recipe, Dish>();
  const boughtDishes = new Map<string, Dish>();
  /**
   * A pot still to come for which the ordinary product was bought: whoever joins it gets the other
   * products they need, but not a version of that one.
   */
  const boughtDish = (batch: Batch, pot: Recipe): Dish => {
    const key = JSON.stringify([batch.recipeId, batch.swaps, batch.ordinary]);
    let dish = boughtDishes.get(key);
    if (dish) return dish;
    const recipe = recipes.get(batch.recipeId)!;
    const servings = people.map((person, at) => {
      const swaps = swapsFor(recipe, [person], ingredients, batch.swaps, batch.ordinary);
      return servingOf(potRecipe(recipe, swaps), at, true);
    });
    boughtDishes.set(key, (dish = { ...dishOf(pot), servings }));
    return dish;
  };
  /** Kept batches may hold a dish that is never chosen, such as a retired one. */
  const dishOfBatch = (batch: Batch): Dish | null => {
    const pot = potOf(recipes, batch);
    if (!pot || !(dishByPot.has(pot) || isKnown({ recipes, ingredients }, batch))) return null;
    // Only for somebody who needs other products it matters that this pot has got its own.
    if (needsVersions && !isMade(batch) && batch.ordinary?.length) return boughtDish(batch, pot);
    if (!needsVersions || !isMade(batch)) return dishMadeOf(pot);
    let dish = readyDishes.get(pot);
    if (!dish) readyDishes.set(pot, (dish = dishOf(pot, true)));
    return dish;
  };

  // ---------------------------------------------------------------- freshness
  const supplyAt = (dish: Dish, day: number, scale: number): Supply => {
    const age = daysBetween(buyDate, dates[day]!);
    const supply: Supply = {
      isFresh: true,
      isTooMuchToFreeze: false,
      garnishes: 0,
      freeze: 0,
      goods: [],
      toBuy: [],
      isShortLived: false,
    };
    let kcal = 0;
    let garnishKcal = 0;
    for (const row of dish.recipe.items) {
      const ingredient = ingredients.get(row.ingredientId)!;
      const grams = (row.grams * scale) / ingredient.edibleShare;
      kcal += ingredient.per100g.kcal * row.grams;
      if (atHome(ingredient, day, !!row.raw) >= grams) continue;
      supply.toBuy.push(ingredient);
      const how = keeping(ingredient, !!row.raw, !!row.raw && !!row.plate && !ingredient.rawAnimal, age);
      if (how === 'no') supply.isFresh = false;
      else if (how === 'garnish') {
        supply.garnishes++;
        garnishKcal += ingredient.per100g.kcal * row.grams;
      } else if (how === 'freeze') supply.freeze += freezerSpace(ingredient, grams);
      else if (isFrozenGoods(ingredient)) supply.goods.push({ ingredient, grams });
      if (how === 'fresh' && ingredient.keepsDays.closed <= SHORT_LIVED_DAYS && !row.plate)
        supply.isShortLived = true;
    }
    if (garnishKcal > BUY_ON_DAY_MAX * kcal) supply.isFresh = false;
    supply.isTooMuchToFreeze = supply.isFresh && supply.freeze > input.freezerGrams;
    if (supply.isTooMuchToFreeze) supply.isFresh = false;
    return supply;
  };
  const supplies = new Map<Dish, Supply[]>();
  /** For two servings. The dinner of the last day is bought on the next trip if need be. */
  const supplyOf = (dish: Dish, day: number, slot: Slot): Supply => {
    let byDay = supplies.get(dish);
    if (!byDay) supplies.set(dish, (byDay = []));
    const isBoughtThen = slot === 'dinner' && day === WEEK_DAYS - 1 && dates[day]! >= buyDate;
    const found = byDay[isBoughtThen ? WEEK_DAYS : day];
    if (found) return found;
    const supply = supplyAt(dish, day, 1);
    if (isBoughtThen)
      Object.assign(supply, {
        isFresh: true,
        isTooMuchToFreeze: false,
        garnishes: 0,
        freeze: 0,
        goods: [],
        isShortLived: false,
      });
    return (byDay[isBoughtThen ? WEEK_DAYS : day] = supply);
  };

  const limitOn = (day: number): number => input.timeLimits[weekday(dates[day]!)] ?? Infinity;
  const chosen = new Map<string, readonly Dish[]>();
  /** Dishes that may be cooked on that day for all these people. */
  const choices = (slot: Slot, eaters: readonly number[], day: number, anyTime = false): readonly Dish[] => {
    const key = `${slot}|${day}|${anyTime}|${eaters.join()}`;
    const known = chosen.get(key);
    if (known) return known;
    const found = (needsVersions ? dishes.map((dish) => dishFor(dish, eaters)) : dishes).filter(
      (dish) =>
        dish.recipe.slots.includes(slot) &&
        (anyTime || dish.recipe.minutes.total <= limitOn(day)) &&
        eaters.every((person) => dish.servings[person]!.fits) &&
        supplyOf(dish, day, slot).isFresh,
    );
    chosen.set(key, found);
    return found;
  };

  /**
   * Dishes that the food at home is enough for if each of these people gets so many calories, however
   * small the pot. Also dishes of every day: with nothing else to buy they are better than none.
   */
  const fromHome = (slot: Slot, eaters: readonly number[], day: number, kcal: readonly number[]): Dish[] => {
    const all = [...recipes.values()].filter((recipe) => recipe.slots.includes(slot));
    return all.flatMap((ordinary) => {
      // Looked at first, since hardly any dish is at home.
      if (!ordinary.items.every((row) => ingredients.has(row.ingredientId))) return [];
      const recipe = madeFor(ordinary, eaters);
      if (!recipe.items.every((row) => atHome(ingredients.get(row.ingredientId)!, day, !!row.raw) > 0))
        return [];
      const dish = mayServe(recipe) ? dishMadeOf(recipe) : null;
      if (!dish || !eaters.every((person) => dish.servings[person]!.fits)) return [];
      let servings = 0;
      eaters.forEach((person, at) => {
        const one = dish.servings[person]!;
        servings += Math.min(Math.max(kcal[at]!, one.min[slot]), one.max[slot]) / one.kcal;
      });
      const isEnough = recipe.items.every((row) => {
        const food = ingredients.get(row.ingredientId)!;
        const grams = (row.grams * servings) / SERVINGS_AT_SCALE_1 / food.edibleShare;
        return atHome(food, day, !!row.raw) >= grams * NEARLY;
      });
      return isEnough ? [dish] : [];
    });
  };

  /** Whether a larger freezer would give this person more dishes to choose from. */
  const lacksFreezer = (person: number, day: number, slot: Slot): boolean =>
    dishes.some(
      (dish) =>
        dish.recipe.slots.includes(slot) &&
        dish.recipe.minutes.total <= limitOn(day) &&
        dish.servings[person]!.fits &&
        supplyOf(dishFor(dish, [person]), day, slot).isTooMuchToFreeze,
    );
  // Days before today are over, unless a meal of theirs is still to be planned.
  const isUnsettled = (day: number) =>
    people.some((_, person) =>
      SLOTS.some((slot) => isOpen(person, day, slot) || settled(person, day, slot) === null),
    );
  const firstOpen = dates.find((_, day) => isUnsettled(day)) ?? input.today;

  return {
    input,
    homeFirst,
    /** Everything before this day has been eaten. */
    from: firstOpen < input.today ? firstOpen : input.today,
    lacksFreezer,
    dates,
    isClosed,
    dishes,
    isOpen,
    openFor,
    settled,
    usualAt,
    keptMealAt: (person: number, day: number, slot: Slot) => keptMeals.get(keyOf(person, day, slot)),
    targetOf,
    isKeptBatch,
    isMade,
    waysOf,
    guestsAt,
    dishOfBatch,
    supplyAt,
    supplyOf,
    limitOn,
    choices,
    fromHome,
    dayOf: (date: string) => daysBetween(input.weekStart, date),
    dateOf: (day: number) => dates[day] ?? addDays(input.weekStart, day),
  };
}
