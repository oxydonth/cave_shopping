// A cooking pattern from `buildWeek` as places for dishes, and quick amounts and costs for every choice.
// The pattern stays; the dishes are chosen anew. Score: docs/plans/WP-9.md, sections 1 and 5.
import { rng } from '../domain/random.ts';
import type { Batch, GuestMeal, Id, Keep, Meal, Recipe, Slot, WeekPlan } from '../domain/types.ts';
import { collectUses, type Use } from '../logic/allocation.ts';
import { daysBetween } from '../logic/days.ts';
import { withoutFrom } from '../logic/fit.ts';
import { isUsual } from '../logic/fixed.ts';
import {
  DAYS_PER_DISH,
  DAY_TOLERANCE,
  SERVINGS_AT_SCALE_1,
  WEEK_DAYS,
  plannedKcal,
} from '../logic/limits.ts';
import { dishId, mealKey, mealNutrition } from '../logic/nutrition.ts';
import { potOf } from '../logic/pot.ts';
import { eatersOf, swapsFor } from '../logic/swaps.ts';
import type { Dish } from '../logic/week/kitchen.ts';
import { comparePlaces, createFoodCost, isSimple, placeFor, type Place } from './food-cost.ts';
import {
  BROKEN,
  ENOUGH_TO_SHARE,
  PER_MISSED,
  PROTEIN_PART,
  RATING,
  RECENT,
  REPEATED,
  SAME_CUISINE,
  SAME_MAIN,
} from './limits.ts';
import type { World } from './world.ts';

/** Sums of such amounts are exact, so a week costs the same in whatever order it was put together. */
const exact = (value: number): number => Math.round(value * 1024) / 1024;

// ---------------------------------------------------------------- the pattern

interface Eating {
  person: number;
  day: number;
  slot: Slot;
  /** Calories this meal should bring. */
  kcal: number;
}
/** What is exchanged as a whole: one dish on given days. */
export interface PlaceForDish {
  kind: 'main' | 'lunch' | 'small';
  slot: Slot;
  meals: Eating[];
  guests: GuestMeal[];
  first: number;
  last: number;
  eaters: number[];
  isDinner: boolean;
  candidates: Candidate[];
}
export interface Candidate {
  dish: Dish;
  /** One for each pot: one for all days, or one a day. */
  cookDays: number[];
}
export interface Pattern {
  /** The valid week it was taken from. */
  plan: WeekPlan;
  /** What is not exchanged: kept, cooked and eaten meals, dishes of every day, meals before the trip. */
  fixed: { batches: Batch[]; meals: Meal[]; guests: GuestMeal[] };
  keep: Keep;
  places: PlaceForDish[];
}

/** Days that share a breakfast or a snack. */
const PAIRS: readonly (readonly number[])[] = [[0, 1], [2, 3], [4, 5], [6]];

export function patternOf(world: World, plan: WeekPlan): Pattern {
  const { week, kitchen, dayOf, tripAt, todayAt } = world;
  const { people, recipes, keep } = week;
  const keptBatches = new Map(keep.batches.map((batch) => [batch.id, batch]));
  const keptMeals = new Set(keep.meals.map(mealKey));
  const personById = new Map(people.map((person) => [person.id, person]));
  const mealsOf = new Map<Id, Meal[]>(plan.batches.map((batch) => [batch.id, []]));
  for (const meal of plan.meals) if (meal.batchId !== undefined) mealsOf.get(meal.batchId)?.push(meal);

  const isFixed = (batch: Batch): boolean => {
    const meals = mealsOf.get(batch.id)!;
    const recipe = recipes.get(batch.recipeId);
    const day = dayOf(batch.cookDate);
    if (keptBatches.has(batch.id) || batch.cooked || day < todayAt || !recipe) return true;
    if (meals.some((meal) => keptMeals.has(mealKey(meal)))) return true;
    // Before the trip there is only what is at home, and `buildWeek` has found dishes for that.
    if (tripAt !== Infinity && day < tripAt) return true;
    return meals.length > 0 && meals.every((meal) => isUsual(meal, recipe, personById.get(meal.personId)));
  };
  const fixedBatches = plan.batches.filter(isFixed);
  const fixedIds = new Set(fixedBatches.map((batch) => batch.id));
  const fixedMeals = plan.meals.filter((meal) => meal.kind !== 'batch' || fixedIds.has(meal.batchId ?? ''));
  const fixed = {
    batches: fixedBatches,
    meals: fixedMeals,
    // Also those who come when nobody of the household eats here: the validator names them.
    guests: plan.guests.filter((guest) => fixedIds.has(guest.batchId) || !mealsOf.has(guest.batchId)),
  };

  const places: PlaceForDish[] = [];
  const positions = new Map(people.map((person, at) => [person.id, at]));
  const eatingOf = (meal: Meal): Eating => {
    const person = positions.get(meal.personId)!;
    const day = dayOf(meal.date);
    return { person, day, slot: meal.slot, kcal: kitchen.targetOf(person, day, meal.slot) };
  };
  const add = (
    kind: PlaceForDish['kind'],
    slot: Slot,
    meals: Eating[],
    guests: GuestMeal[],
    cookDay?: number,
  ) => {
    const days = meals.map((meal) => meal.day);
    const first = cookDay ?? Math.min(...days);
    const last = Math.max(...days);
    const eaters = [...new Set(meals.map((meal) => meal.person))].sort((a, b) => a - b);
    const place: PlaceForDish = {
      kind,
      slot,
      meals,
      guests,
      first,
      last,
      eaters,
      isDinner: meals.some((meal) => meal.slot === 'dinner'),
      candidates: [],
    };
    place.candidates = candidatesFor(
      world,
      place,
      [...new Set(days)].sort((a, b) => a - b),
    );
    places.push(place);
  };

  const small: { slot: Slot; eating: Eating }[] = [];
  for (const batch of plan.batches) {
    if (fixedIds.has(batch.id)) continue;
    const meals = mealsOf.get(batch.id)!;
    if (meals.length === 0) continue;
    const guests = plan.guests.filter((guest) => guest.batchId === batch.id);
    const slots = new Set(meals.map((meal) => meal.slot));
    const isSmall = [...slots].every((slot) => slot === 'breakfast' || slot === 'snack');
    if (isSmall && guests.length === 0 && new Set(meals.map((meal) => meal.date)).size === 1) {
      for (const meal of meals) small.push({ slot: meal.slot, eating: eatingOf(meal) });
      continue;
    }
    const slot = (['dinner', 'lunch', 'breakfast', 'snack'] as const).find((one) => slots.has(one))!;
    add(slot === 'dinner' ? 'main' : 'lunch', slot, meals.map(eatingOf), guests, dayOf(batch.cookDate));
  }
  for (const slot of ['breakfast', 'snack'] as const)
    for (const pair of PAIRS) {
      const meals = small
        .filter((one) => one.slot === slot && pair.includes(one.eating.day))
        .map((one) => one.eating)
        .sort((a, b) => a.day - b.day || a.person - b.person);
      const eaters = [...new Set(meals.map((meal) => meal.person))];
      if (meals.length === 0) continue;
      if (eaters.length > 1) {
        add('small', slot, meals, []);
        if (places.at(-1)!.candidates.length >= ENOUGH_TO_SHARE) continue;
        places.pop();
      }
      for (const person of eaters)
        add(
          'small',
          slot,
          meals.filter((meal) => meal.person === person),
          [],
        );
    }

  // The dishes of every day have their amounts; so has what is cooked before the trip.
  return {
    plan,
    fixed,
    keep: {
      batches: [...keep.batches, ...fixedBatches.filter((batch) => !keptBatches.has(batch.id))],
      meals: [...keep.meals, ...fixedMeals.filter((meal) => !keptMeals.has(mealKey(meal)))],
    },
    places,
  };
}

/** What WP4 lets these people eat on these days, and how often it has to be cooked. */
function candidatesFor({ kitchen }: World, place: PlaceForDish, days: readonly number[]): Candidate[] {
  const { slot, eaters, first, last, kind } = place;
  const found: Candidate[] = [];
  const onDay = new Map(days.map((day) => [day, new Set(kitchen.choices(slot, eaters, day))]));
  for (const dish of kitchen.choices(slot, eaters, first)) {
    if (dish.recipe.leftovers.days >= last - first) found.push({ dish, cookDays: [first] });
    else if (kind === 'small' && days.every((day) => onDay.get(day)!.has(dish)))
      found.push({ dish, cookDays: [...days] });
  }
  return found.sort((a, b) => (a.dish.recipe.id < b.dish.recipe.id ? -1 : 1));
}

// ---------------------------------------------------------------- a choice as a plan

/** The week with these dishes, its amounts still to be chosen. */
export function planOf(world: World, pattern: Pattern, chosen: readonly number[]): WeekPlan {
  const { week, dateOf } = world;
  const { people, recipes } = week;
  const batches: Batch[] = pattern.fixed.batches.map((batch) => ({ ...batch }));
  const meals: Meal[] = pattern.fixed.meals.map((meal) => ({ ...meal }));
  const guests: GuestMeal[] = pattern.fixed.guests.map((guest) => ({ ...guest }));
  pattern.places.forEach((place, at) => {
    const candidate = place.candidates[chosen[at]!]!;
    candidate.cookDays.forEach((cookDay, n) => {
      const id = `new-${at}-${n}`;
      const until = candidate.cookDays[n + 1] ?? Infinity;
      const own: Meal[] = place.meals
        .filter((meal) => meal.day >= cookDay && meal.day < until)
        .map(({ person, day, slot }) => ({
          personId: people[person]!.id,
          date: dateOf(day),
          slot,
          kind: 'batch',
          batchId: id,
        }));
      const batch: Batch = { id, recipeId: candidate.dish.recipe.id, scale: 0, cookDate: dateOf(cookDay) };
      const swaps = swapsFor(recipes.get(batch.recipeId)!, eatersOf(batch, own, people), week.ingredients);
      if (Object.keys(swaps).length > 0) batch.swaps = swaps;
      batches.push(batch);
      meals.push(...own);
      guests.push(...place.guests.map((guest) => ({ ...guest, batchId: id })));
    });
  });
  const { id, weekStart, shoppingDay } = world.input;
  return { id, weekStart, shoppingDay, batches, meals, guests };
}

// ---------------------------------------------------------------- what people like

/** The item that brings most of the protein; all kinds of one food together. */
export function mainOf(recipe: Recipe, world: World): Id {
  let main = '';
  let most = 0;
  for (const { ingredientId, grams } of recipe.items) {
    const food = world.input.ingredients.get(ingredientId);
    const protein = food ? food.per100g.protein * grams : 0;
    if (protein <= most) continue;
    most = protein;
    main = food!.family ?? food!.id;
  }
  return main;
}
/** Cents for a dish at one place in the week, whatever else is in it. */
export function tasteOf(recipe: Recipe, { input }: World): number {
  const id = dishId(recipe);
  const rating = Math.min(1, Math.max(-1, input.ratings[id] ?? 0));
  return (input.recentRecipes.includes(id) ? RECENT : 0) - RATING * rating;
}

// ---------------------------------------------------------------- quick amounts

/** What one pot takes of one food. */
export interface Row {
  food: number;
  place: Place;
  grams: number;
}
/** A candidate as numbers: which food at which place, and what it does to each day. */
interface Numbers {
  base: number;
  dish: number;
  main: number;
  cuisine: number;
  pots: number;
  /** What it takes of each food, by place. Foods at home first: using them up can make a dish cheaper.
   * Then the dearest, so that a dish that is too dear is soon found out. */
  foods: number[];
  amounts: { at: number; grams: number }[][];
  /** So many of them are at home. */
  atHome: number;
  /** Where its answers are kept, see `createState`. */
  offset: number;
  /** By meal of the place: protein, and the calories of the smallest and the largest portion. */
  protein: number[];
  least: number[];
  most: number[];
}
/** When somebody eats a dish: days as bits, in all and by person. */
interface Occupies {
  isDinner: boolean;
  days: number;
  daysOf: readonly number[];
}
interface Occupied extends Occupies {
  dish: number;
}
/** A dinner is cooked once a week, and no dish is eaten from two pots on a day. */
const isForbidden = (a: Occupies, b: Occupies): boolean =>
  a.isDinner || b.isDinner || (a.days & b.days) !== 0;
const tooOften = (days: number): number => BROKEN * Math.max(0, days - DAYS_PER_DISH);

const bits = (days: readonly number[]): number => days.reduce((all, day) => all | (1 << day), 0);
const countBits = (value: number): number => {
  let count = 0;
  for (let rest = value; rest; rest &= rest - 1) count++;
  return count;
};

export type Model = ReturnType<typeof createModel>;

/** All numbers of one pattern. The prices come later, in `createState`. */
export function createModel(world: World, pattern: Pattern) {
  const { week, kitchen, foodOf, tripAt, todayAt, dateOf } = world;
  const { people, recipes, ingredients, today } = week;
  const { places } = pattern;
  const numberOf = <T>(known: Map<T, number>, key: T): number => {
    let found = known.get(key);
    if (found === undefined) known.set(key, (found = known.size));
    return found;
  };
  const dishNumbers = new Map<Id, number>();
  const mainNumbers = new Map<Id, number>();
  const cuisines = new Map<string, number>();

  const shoppingDay = daysBetween(today, week.shoppingDay);
  const usesOf = (plan: Pick<WeekPlan, 'batches' | 'meals' | 'guests'>): Use[] =>
    collectUses(
      [{ id: week.id, weekStart: week.weekStart, shoppingDay: week.shoppingDay, ...plan }],
      recipes,
      ingredients,
      today,
      [shoppingDay],
    );

  // ---------------------------------------------------------------- which foods, and when
  const rowsOf = (uses: readonly Use[], isKept = false): Row[] =>
    uses.map((use) => {
      const food = foodOf(use.ingredientId);
      return {
        food: food.at,
        place: placeFor(food, tripAt, { ...use, day: use.day + todayAt }, isKept),
        grams: use.grams,
      };
    });

  /** The pots of a candidate with the amounts that the calories ask for. */
  const potsOf = (place: PlaceForDish, { dish, cookDays }: Candidate) => {
    const { recipe } = dish;
    const batches: Batch[] = [];
    const meals: Meal[] = [];
    const guests: GuestMeal[] = [];
    const servings = place.meals.map(({ person, slot, kcal }) => {
      const one = dish.servings[person]!;
      return one.kcal > 0 ? Math.min(Math.max(kcal, one.min[slot]), one.max[slot]) / one.kcal : 1;
    });
    const swaps = swapsFor(
      recipes.get(recipe.id)!,
      place.eaters.map((person) => people[person]!),
      ingredients,
    );
    cookDays.forEach((cookDay, n) => {
      const id = `new-${n}`;
      const until = cookDays[n + 1] ?? Infinity;
      const own = place.meals.flatMap((meal, at) => (meal.day >= cookDay && meal.day < until ? [at] : []));
      const invited = place.guests.reduce((sum, guest) => sum + guest.servings, 0);
      const all = own.reduce((sum, at) => sum + servings[at]!, invited);
      batches.push({
        id,
        recipeId: recipe.id,
        scale: all / SERVINGS_AT_SCALE_1,
        cookDate: dateOf(cookDay),
        ...(Object.keys(swaps).length > 0 && { swaps }),
      });
      for (const at of own) {
        const { person, day, slot } = place.meals[at]!;
        const without = withoutFrom(recipe, people[person]!, ingredients, false);
        meals.push({
          personId: people[person]!.id,
          date: dateOf(day),
          slot,
          kind: 'batch',
          batchId: id,
          share: servings[at]! / all,
          ...(without.length > 0 && { without }),
        });
      }
      guests.push(...place.guests.map((guest) => ({ ...guest, batchId: id })));
    });
    return { batches, meals, guests, servings };
  };

  const rows = places.map((place) => {
    const meals = place.meals.map(({ person, day, slot, kcal }) => `${person} ${day} ${slot} ${kcal}`);
    const guests = place.guests.map((guest) => guest.servings);
    return place.candidates.map((candidate) => {
      const { dish, cookDays } = candidate;
      const key = [dish.recipe.id, cookDays.join(), guests.join(), ...meals].join('|');
      let found = world.amounts.get(key);
      if (!found) {
        const pots = potsOf(place, candidate);
        world.amounts.set(key, (found = { rows: rowsOf(usesOf(pots)), servings: pots.servings }));
      }
      return found;
    });
  });
  const fixedRows = [
    ...rowsOf(usesOf(pattern.fixed), true),
    ...[...world.fromOpen, ...world.carried].map(({ ingredientId, grams, date }): Row => {
      const food = foodOf(ingredientId);
      const use = { raw: false, garnish: false, lastDinner: false, nextTrip: false };
      return {
        food: food.at,
        place: placeFor(food, tripAt, { ...use, day: world.dayOf(date) }, true),
        grams,
      };
    }),
  ];
  // Food that no dish uses can still spoil.
  for (const id of world.lotsOf.keys()) foodOf(id);

  const placesOf: Place[][] = world.foods.map(() => []);
  const samePlace = (a: Place, b: Place): boolean => comparePlaces(a, b) === 0;
  for (const row of [...rows.flat(2).flatMap((one) => one.rows), ...fixedRows])
    if (!placesOf[row.food]!.some((place) => samePlace(place, row.place)))
      placesOf[row.food]!.push(row.place);
  for (const list of placesOf) list.sort(comparePlaces);
  const simple = world.foods.map((food, at) => placesOf[at]!.length > 0 && isSimple(food, placesOf[at]!));
  const positionOf = (row: Row): number =>
    placesOf[row.food]!.findIndex((place) => samePlace(place, row.place));

  let kept = 0;
  const numbersOf = (
    place: PlaceForDish,
    candidate: Candidate,
    one: { rows: Row[]; servings: number[] },
  ): Numbers => {
    const { dish, cookDays } = candidate;
    const taken = new Map<number, Map<number, number>>();
    for (const row of one.rows) {
      const places = taken.get(row.food) ?? new Map<number, number>();
      const at = simple[row.food] ? 0 : positionOf(row);
      taken.set(row.food, places.set(at, (places.get(at) ?? 0) + exact(row.grams)));
    }
    const rank = (food: number): number => {
      const { lots, usual } = world.foods[food]!;
      if (lots.length > 0) return Infinity;
      return [...taken.get(food)!.values()].reduce((sum, grams) => sum + grams * usual, 0);
    };
    const foods = [...taken.keys()].sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      return x === y ? a - b : y - x;
    });
    const serving = (at: number) => dish.servings[place.meals[at]!.person]!;
    return {
      base: tasteOf(dish.recipe, world),
      dish: numberOf(dishNumbers, dish.id),
      main: numberOf(mainNumbers, mainOf(dish.recipe, world)),
      cuisine: numberOf(cuisines, dish.recipe.cuisine),
      pots: cookDays.length,
      foods,
      amounts: foods.map((food) => [...taken.get(food)!].map(([at, grams]) => ({ at, grams }))),
      atHome: foods.filter((food) => world.foods[food]!.lots.length > 0).length,
      offset: (kept += foods.length) - foods.length,
      protein: one.servings.map((servings, at) => exact(servings * serving(at).protein)),
      least: place.meals.map((meal, at) => exact(serving(at).min[meal.slot])),
      most: place.meals.map((meal, at) => exact(serving(at).max[meal.slot])),
    };
  };
  const numbers = places.map((place, at) =>
    place.candidates.map((candidate, n) => numbersOf(place, candidate, rows[at]![n]!)),
  );

  // ---------------------------------------------------------------- what is settled
  const occupied: Occupied[] = [];
  let settled = 0;
  const mainCounts: number[] = [];
  const cuisineCounts: number[] = [];
  const fixedProtein = people.map(() => new Float64Array(WEEK_DAYS));
  const fixedAmounts = world.foods.map((_, at) => new Float64Array(Math.max(1, placesOf[at]!.length)));
  for (const row of fixedRows)
    fixedAmounts[row.food]![simple[row.food] ? 0 : positionOf(row)]! += exact(row.grams);
  const personAt = new Map(people.map((person, at) => [person.id, at]));
  for (const batch of pattern.fixed.batches) {
    const recipe = potOf(recipes, batch);
    const meals = pattern.fixed.meals.filter((meal) => meal.batchId === batch.id);
    if (!recipe || meals.length === 0) continue;
    const isEveryDay = meals.every((meal) => isUsual(meal, recipe, people[personAt.get(meal.personId)!]));
    if (isEveryDay) continue;
    const days = meals.map((meal) => world.dayOf(meal.date));
    const dish = numberOf(dishNumbers, dishId(recipe));
    if (occupied.some((one) => one.dish === dish)) settled += REPEATED;
    settled += tasteOf(recipe, world);
    occupied.push({
      dish,
      isDinner: meals.some((meal) => meal.slot === 'dinner'),
      days: bits(days),
      daysOf: people.map(({ id }) =>
        bits(meals.filter((meal) => meal.personId === id).map((meal) => world.dayOf(meal.date))),
      ),
    });
    const main = numberOf(mainNumbers, mainOf(recipe, world));
    mainCounts[main] = (mainCounts[main] ?? 0) + 1;
    if (mainCounts[main] > SAME_MAIN.free) settled += SAME_MAIN.cents;
    if (!meals.some((meal) => meal.slot === 'dinner')) continue;
    const cuisine = numberOf(cuisines, recipe.cuisine);
    cuisineCounts[cuisine] = (cuisineCounts[cuisine] ?? 0) + 1;
    if (cuisineCounts[cuisine] > SAME_CUISINE.free) settled += SAME_CUISINE.cents;
  }
  const fixedPlan: WeekPlan = { ...pattern.plan, ...pattern.fixed };
  for (const meal of pattern.fixed.meals) {
    const day = world.dayOf(meal.date);
    const person = personAt.get(meal.personId);
    if (meal.kind !== 'batch' || person === undefined || day < 0 || day >= WEEK_DAYS) continue;
    const batch = pattern.fixed.batches.find((one) => one.id === meal.batchId);
    if (!batch || !potOf(recipes, batch)) continue;
    fixedProtein[person]![day]! += exact(
      mealNutrition(fixedPlan, mealKey(meal), recipes, ingredients, people).protein,
    );
  }
  /** Calories of the meals that are chosen here, and the protein they have to bring. */
  const wanted = people.map(() => new Float64Array(WEEK_DAYS));
  for (const place of places)
    for (const meal of place.meals) wanted[meal.person]![meal.day]! += exact(meal.kcal);
  const proteinNeeded = people.map((person, at) =>
    Float64Array.from({ length: WEEK_DAYS }, (_, day) => {
      let out = 0;
      for (const meal of pattern.fixed.meals)
        if (meal.personId === person.id && meal.kind === 'eatenOut' && world.dayOf(meal.date) === day)
          out += kitchen.settled(at, day, meal.slot)?.kcal ?? 0;
      const part = Math.max(0, 1 - out / plannedKcal(person));
      return Math.max(0, PROTEIN_PART * person.proteinMinG * part - fixedProtein[at]![day]!);
    }),
  );
  const spare = people.map((person) => DAY_TOLERANCE * plannedKcal(person));

  const occupies = places.map((place) => ({
    isDinner: place.isDinner,
    days: bits(place.meals.map((meal) => meal.day)),
    daysOf: people.map((_, person) =>
      bits(place.meals.filter((meal) => meal.person === person).map((meal) => meal.day)),
    ),
  }));

  return {
    world,
    pattern,
    places,
    numbers,
    placesOf,
    simple,
    fixedAmounts,
    occupied,
    occupies,
    settled,
    mainCounts,
    cuisineCounts,
    mains: mainNumbers.size,
    cuisines: cuisines.size,
    wanted,
    proteinNeeded,
    spare,
    kept,
  };
}

// ---------------------------------------------------------------- a week in the making

export type State = ReturnType<typeof createState>;

/** A choice of dishes with its score in these shops, changed one place at a time. */
export function createState(model: Model, shops: readonly number[]) {
  const { world, places, numbers, placesOf, simple, occupied, occupies, wanted, proteinNeeded, spare } =
    model;
  const { foods } = world;
  const limit = world.input.freezerGrams;
  const mostPlaces = Math.max(1, ...placesOf.map((list) => list.length));
  const cost = createFoodCost(world, shops, mostPlaces);
  const chosen = places.map(() => -1);
  const amounts = model.fixedAmounts.map((list) => Float64Array.from(list));
  const cents = new Float64Array(foods.length);
  const rooms = new Float64Array(foods.length);
  const mains = Array.from({ length: model.mains }, (_, at) => model.mainCounts[at] ?? 0);
  const cuisines = Array.from({ length: model.cuisines }, (_, at) => model.cuisineCounts[at] ?? 0);
  const people = wanted.map((_, person) => person);
  const day = () => people.map(() => new Float64Array(WEEK_DAYS));
  const protein = day();
  const assigned = day();
  const least = day();
  const most = day();
  const scratch = new Float64Array(mostPlaces);
  const days = people.map(() => 0);
  /** Foods that can take room in the freezer. */
  const roomy = placesOf.flatMap((list, food) => (list.length > 0 && !simple[food] ? [food] : []));
  const roomTaken = () => roomy.reduce((sum, food) => sum + rooms[food]!, 0);
  /** Says what is in the week of one food: the sum of whole numbers, one for each dish that takes it. */
  const marks = new Float64Array(foods.length);
  const draw = rng(1);
  const marksOf = numbers.map((list) => list.map(() => 1 + Math.floor(draw() * 2 ** 47)));
  const keptFor = new Float64Array(model.kept).fill(-1);
  const keptCents = new Float64Array(model.kept);
  const keptRoom = new Float64Array(model.kept);
  let room = 0;
  let evaluations = 0;

  const costOf = (food: number): number => {
    const all = amounts[food]!;
    return simple[food] ? cost.simple(foods[food]!, all[0]!) : cost.full(foods[food]!, placesOf[food]!, all);
  };
  const isUsed = (food: number): boolean => placesOf[food]!.length > 0 || foods[food]!.lots.length > 0;
  for (let food = 0; food < model.fixedAmounts.length; food++) {
    if (!isUsed(food)) continue;
    cents[food] = costOf(food);
    rooms[food] = cost.room();
  }
  room = roomTaken();

  const overfull = (grams: number): number =>
    grams > limit + 1e-6 ? BROKEN + PER_MISSED.freezerGram * (grams - limit) : 0;
  /** What is wrong with a day, judged by the meals that have a dish so far. */
  const dayCost = (
    person: number,
    at: number,
    moreP: number,
    moreA: number,
    moreL: number,
    moreM: number,
  ) => {
    const part = assigned[person]![at]! + moreA;
    if (part <= 0) return 0;
    let sum = 0;
    // One meal can make up for another, as far as their portions go.
    const short = part - most[person]![at]! - moreM - spare[person]!;
    const over = least[person]![at]! + moreL - part - spare[person]!;
    for (const miss of [short, over]) if (miss > 0) sum += BROKEN + PER_MISSED.kcal * miss;
    const needed = (proteinNeeded[person]![at]! * part) / wanted[person]![at]!;
    const missing = needed - protein[person]![at]! - moreP;
    return missing > 1e-6 ? sum + BROKEN + PER_MISSED.proteinGram * missing : sum;
  };

  /** Repetition: what WP4 forbids, and what is only dull. */
  const repeatCost = (slot: number, dish: number): number => {
    const own = occupies[slot]!;
    let sum = 0;
    days.fill(0);
    let isRepeated = false;
    const meet = (other: Occupies) => {
      isRepeated = true;
      if (isForbidden(own, other)) sum += BROKEN;
      for (const person of people) days[person]! += countBits(other.daysOf[person]!);
    };
    for (let at = 0; at < chosen.length; at++)
      if (at !== slot && chosen[at]! >= 0 && numbers[at]![chosen[at]!]!.dish === dish) meet(occupies[at]!);
    for (const one of occupied) if (one.dish === dish) meet(one);
    if (!isRepeated) return 0;
    for (const person of people)
      sum += tooOften(days[person]! + countBits(own.daysOf[person]!)) - tooOften(days[person]!);
    return sum + REPEATED;
  };
  const daysTooMany = (same: readonly Occupies[]): number =>
    people.reduce(
      (sum, person) => sum + tooOften(same.reduce((count, one) => count + countBits(one.daysOf[person]!), 0)),
      0,
    );
  const mainCost = (count: number): number => SAME_MAIN.cents * Math.max(0, count - SAME_MAIN.free);
  const cuisineCost = (count: number): number => SAME_CUISINE.cents * Math.max(0, count - SAME_CUISINE.free);

  const markOf = (slot: number, candidate: number): number => marksOf[slot]![candidate]!;
  /** Most answers do not change from one round to the next: each is kept for what is else in the week. */
  const answer = (one: Numbers, n: number): void => {
    const food = one.foods[n]!;
    const now = amounts[food]!;
    for (let at = 0; at < now.length; at++) scratch[at] = now[at]!;
    for (const { at, grams } of one.amounts[n]!) scratch[at]! += grams;
    const at = one.offset + n;
    keptFor[at] = marks[food]!;
    keptCents[at] = simple[food]
      ? cost.simple(foods[food]!, scratch[0]!)
      : cost.full(foods[food]!, placesOf[food]!, scratch);
    keptRoom[at] = cost.room();
  };

  /** What a dish adds at a place that is empty; stops early once it is not better than `best`. */
  const added = (slot: number, candidate: number, best = Infinity): number => {
    evaluations++;
    const one = numbers[slot]![candidate]!;
    const { meals, isDinner } = places[slot]!;
    let sum = one.base + repeatCost(slot, one.dish);
    sum += mainCost(mains[one.main]! + one.pots) - mainCost(mains[one.main]!);
    if (isDinner) sum += cuisineCost(cuisines[one.cuisine]! + 1) - cuisineCost(cuisines[one.cuisine]!);
    for (let n = 0; n < meals.length; n++) {
      const { person, day: at, kcal } = meals[n]!;
      // Two meals of a place on one day are never for the same person.
      sum +=
        dayCost(person, at, one.protein[n]!, exact(kcal), one.least[n]!, one.most[n]!) -
        dayCost(person, at, 0, 0, 0, 0);
    }
    const { foods: own, offset, atHome } = one;
    // Only food at home can make a dish cheaper, and never by more than that food costs now.
    let savable = overfull(room);
    for (let n = 0; n < atHome; n++) savable += cents[own[n]!]!;
    if (sum - savable >= best) return Infinity;
    let more = 0;
    for (let n = 0; n < own.length; n++) {
      const food = own[n]!;
      const at = offset + n;
      if (keptFor[at] !== marks[food]) answer(one, n);
      sum += keptCents[at]! - cents[food]!;
      more += keptRoom[at]! - rooms[food]!;
      if (n < atHome) savable -= cents[food]!;
      if (sum - savable + overfull(room + more) >= best) return Infinity;
    }
    return sum + overfull(room + more) - overfull(room);
  };

  const change = (slot: number, candidate: number, sign: 1 | -1): void => {
    const one = numbers[slot]![candidate]!;
    const { meals, isDinner } = places[slot]!;
    mains[one.main]! += sign * one.pots;
    if (isDinner) cuisines[one.cuisine]! += sign;
    meals.forEach(({ person, day: at, kcal }, n) => {
      protein[person]![at]! += sign * one.protein[n]!;
      assigned[person]![at]! += sign * exact(kcal);
      least[person]![at]! += sign * one.least[n]!;
      most[person]![at]! += sign * one.most[n]!;
    });
    const mark = markOf(slot, candidate);
    one.foods.forEach((food, n) => {
      for (const { at, grams } of one.amounts[n]!) amounts[food]![at]! += sign * grams;
      marks[food]! += sign * mark;
      cents[food] = costOf(food);
      rooms[food] = cost.room();
    });
    room = roomTaken();
    chosen[slot] = sign > 0 ? candidate : -1;
  };

  /** Worked out anew from what is in the week; the same for the same dishes, however they got there. */
  const score = (): number => {
    let sum = model.settled;
    for (let food = 0; food < cents.length; food++) sum += cents[food]!;
    for (const person of people)
      for (let at = 0; at < WEEK_DAYS; at++) sum += dayCost(person, at, 0, 0, 0, 0);
    const byDish = new Map<number, Occupies[]>();
    for (const one of occupied) byDish.set(one.dish, [...(byDish.get(one.dish) ?? []), one]);
    const settledDays = [...byDish.values()].reduce((all, same) => all + daysTooMany(same), 0);
    chosen.forEach((candidate, slot) => {
      if (candidate < 0) return;
      const { dish, base } = numbers[slot]![candidate]!;
      const own = occupies[slot]!;
      const same = byDish.get(dish) ?? [];
      sum += base + (same.length > 0 ? REPEATED : 0);
      for (const other of same) if (isForbidden(own, other)) sum += BROKEN;
      byDish.set(dish, [...same, own]);
    });
    for (const same of byDish.values()) sum += daysTooMany(same);
    sum -= settledDays;
    mains.forEach((count, at) => (sum += mainCost(count) - mainCost(model.mainCounts[at] ?? 0)));
    cuisines.forEach((count, at) => (sum += cuisineCost(count) - cuisineCost(model.cuisineCounts[at] ?? 0)));
    return sum + overfull(roomTaken());
  };

  /** Whether a dish needs food that is neither at home nor sold here, whatever else is in the week. */
  const lacks = (slot: number, candidate: number): boolean => {
    const one = numbers[slot]![candidate]!;
    return one.foods.some((food, n) => {
      scratch.fill(0);
      for (const { at, grams } of one.amounts[n]!) scratch[at] = grams;
      if (simple[food]) cost.simple(foods[food]!, scratch[0]!);
      else cost.full(foods[food]!, placesOf[food]!, scratch);
      return cost.missing() > 1e-6;
    });
  };
  /** By place, the dishes that are possible here. */
  const allowed = places.map(({ candidates }, slot) =>
    candidates.flatMap((_, candidate) => (lacks(slot, candidate) ? [] : [candidate])),
  );

  return {
    model,
    shops,
    chosen,
    allowed,
    added,
    put: (slot: number, candidate: number) => change(slot, candidate, 1),
    take: (slot: number) => change(slot, chosen[slot]!, -1),
    score,
    evaluations: () => evaluations,
    costOf: (food: number) => cents[food]!,
    room: () => room,
  };
}
