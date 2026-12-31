// The independent check of a finished week: it recalculates everything from scales and shares, and
// has only itemsForBatch, fitFor and the limits in common with the solver.
import { weekday } from '../domain/dates.ts';
import type {
  Batch,
  DateStr,
  Id,
  Ingredient,
  Keep,
  Meal,
  Person,
  Problem,
  Recipe,
  StockItem,
  WeekInput,
  WeekPlan,
} from '../domain/types.ts';
import { decide, keeping, waitsForNextTrip, type Use } from './allocation.ts';
import { daysBetween, weekDates } from './days.ts';
import { fitFor, type Fit } from './fit.ts';
import { fixedParts, isKnown, isUsual, type Fixed } from './fixed.ts';
import {
  BUFFER_MAX,
  BUY_ON_DAY_MAX,
  DAY_TOLERANCE,
  DAYS_PER_DISH,
  DINNER_BATCHES,
  LOW_TARGET,
  MEALS_PER_BATCH,
  PLATE_GRAMS,
  PORTION,
  SERVINGS_AT_SCALE_1,
  SLOTS,
  UNASSIGNED_MAX,
  WEEK_TOLERANCE,
  plannedKcal,
} from './limits.ts';
import { batchItems, dishId, guestShare, mealKey, rowIsLeftOut, type BatchItem } from './nutrition.ts';
import { isFrozenGoods } from './place.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;

export interface ValidateOptions {
  /** The day the food is bought, if not the plan's `shoppingDay`; null = no trip, all must be at home. */
  tripDay?: DateStr | null;
  stock?: StockItem[];
  /** Without it there is no limit. */
  freezerGrams?: number;
  /** Fixed amounts, as for `setPortions`: problems that only they cause are warnings. */
  keep?: Keep;
  from?: DateStr;
  /** Adds the checks `overTime` and `cookDaysOver`. */
  timeLimits?: WeekInput['timeLimits'];
  cookDays?: number;
}

/** For rounding errors only. */
const EPSILON = 1e-6;
/** Whole pieces make the bounds of a day coarse; this near to them it counts as being at the limit. */
const AT_LIMIT = 0.015;
/** Protein is measured less exactly than calories, a missing hundredth of a per cent is no problem. */
const PROTEIN_TOLERANCE = 1e-4;

/** `badInput` for targets that cannot be planned with, `targetLow` for unusually low ones. */
export function checkPeople(people: readonly Person[]): Problem[] {
  const problems: Problem[] = [];
  for (const person of people) {
    const { id: personId, dailyKcal, bufferKcal, proteinMinG } = person;
    const shares = SLOTS.map((slot) => person.slotShares[slot]);
    const isGood =
      dailyKcal > 0 &&
      dailyKcal < Infinity &&
      bufferKcal >= 0 &&
      bufferKcal < BUFFER_MAX * dailyKcal &&
      proteinMinG >= 0 &&
      proteinMinG < Infinity &&
      shares.every((share) => share >= 0 && share < Infinity) &&
      shares.some((share) => share > 0);
    if (!isGood) problems.push({ code: 'badInput', severity: 'error', personId });
    else if (dailyKcal < LOW_TARGET)
      problems.push({
        code: 'targetLow',
        severity: 'warning',
        personId,
        actual: dailyKcal,
        limit: LOW_TARGET,
      });
  }
  return problems;
}

/** Calories of a meal out. Without an estimate it counts as an ordinary meal of that slot. */
export function outKcal(meal: Meal, person: Person): number {
  if (meal.kcalAssumed !== undefined) return meal.kcalAssumed;
  const all = SLOTS.reduce((sum, slot) => sum + person.slotShares[slot], 0);
  return (plannedKcal(person) * person.slotShares[meal.slot]) / all;
}

/** Checks a finished week with its own sums. */
export function validateWeek(
  plan: WeekPlan,
  people: Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  opts: ValidateOptions = {},
): Problem[] {
  return [
    ...checkWeek(plan, people, recipes, ingredients, opts),
    ...checkFreshness(plan, people, recipes, ingredients, opts),
  ];
}

// ---------------------------------------------------------------- all but freshness

interface Known {
  batch: Batch;
  recipe: Recipe;
  items: BatchItem[];
  whole: Sums;
  meals: Meal[];
}
type FitOf = (recipe: Recipe, person: Person) => Fit;

/** Everything that depends on plan, people and recipes only. `fitOf` may be a cached `fitFor`. */
export function checkWeek(
  plan: WeekPlan,
  people: readonly Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  opts: Pick<ValidateOptions, 'keep' | 'from' | 'timeLimits' | 'cookDays'> = {},
  fitOf: FitOf = (recipe, person) => fitFor(recipe, person, ingredients),
): Problem[] {
  const problems = checkPeople(people);
  const fixed = fixedParts(opts.keep, opts.from);
  const personById = new Map(people.map((person) => [person.id, person]));
  const dates = weekDates(plan.weekStart);
  const known = new Map<Id, Known>();

  for (const batch of plan.batches) {
    if (known.has(batch.id) || !(batch.scale > 0) || batch.scale === Infinity) {
      problems.push({ code: 'badInput', severity: 'error', batchId: batch.id, actual: batch.scale });
      continue;
    }
    if (!isKnown({ recipes, ingredients }, batch.recipeId)) {
      problems.push({ code: 'unknownId', severity: 'error', batchId: batch.id, recipeId: batch.recipeId });
      continue;
    }
    const recipe = recipes.get(batch.recipeId)!;
    const items = batchItems(recipe, batch.scale, ingredients);
    known.set(batch.id, { batch, recipe, items, whole: sumsOf(items, ingredients), meals: [] });
  }

  const mealByKey = new Map<string, Meal>();
  for (const meal of plan.meals) {
    const at = { personId: meal.personId, date: meal.date, slot: meal.slot };
    if (!personById.has(meal.personId)) problems.push({ code: 'unknownId', severity: 'error', ...at });
    else if (mealByKey.has(mealKey(meal)) || meal.date < plan.weekStart || meal.date > dates.at(-1)!)
      problems.push({ code: 'badInput', severity: 'error', ...at });
    else {
      mealByKey.set(mealKey(meal), meal);
      if (meal.kind !== 'batch') continue;
      const batch = known.get(meal.batchId ?? '');
      if (batch) batch.meals.push(meal);
      // A batch that exists but cannot be calculated has been named above.
      else if (!plan.batches.some((one) => one.id === meal.batchId))
        problems.push({ code: 'unknownId', severity: 'error', ...at, batchId: meal.batchId ?? '' });
    }
  }

  problems.push(...checkGuests(plan, known));
  for (const one of known.values()) problems.push(...checkBatch(one, plan, personById, fixed, opts, fitOf));
  problems.push(...checkRepetition([...known.values()], personById, fixed));
  if (opts.cookDays !== undefined) {
    const days = new Set(
      [...known.values()]
        .filter((one) => one.meals.some((meal) => meal.slot === 'dinner'))
        .map((one) => one.batch.cookDate),
    );
    if (days.size > opts.cookDays)
      problems.push({ code: 'cookDaysOver', severity: 'warning', actual: days.size, limit: opts.cookDays });
  }
  for (const person of people) {
    // Without a usable target only the open meals can be named.
    const hasTarget = checkPeople([person]).every((problem) => problem.code !== 'badInput');
    problems.push(...checkIntake(dates, person, hasTarget, mealByKey, known, ingredients, fixed));
  }
  return problems;
}

function checkGuests(plan: WeekPlan, known: ReadonlyMap<Id, Known>): Problem[] {
  const problems: Problem[] = [];
  for (const { date, slot, batchId, servings } of plan.guests) {
    const eats = plan.meals.some((meal) => meal.kind === 'batch' && meal.date === date && meal.slot === slot);
    if (!eats) problems.push({ code: 'guestsAlone', severity: 'warning', date, slot });
    else if (!plan.batches.some((batch) => batch.id === batchId))
      problems.push({ code: 'unknownId', severity: 'error', date, slot, batchId });
    else if (!(servings > 0)) problems.push({ code: 'badInput', severity: 'error', date, slot, batchId });
    else if (known.has(batchId)) {
      const { batch, recipe } = known.get(batchId)!;
      const late = daysBetween(batch.cookDate, date) > recipe.leftovers.days;
      if (date < batch.cookDate || late)
        problems.push({
          code: late ? 'tooOld' : 'beforeCooking',
          severity: 'error',
          date,
          slot,
          batchId,
          recipeId: recipe.id,
        });
    }
  }
  return problems;
}

/** Calories, protein and cooked weight of some items. */
interface Sums {
  kcal: number;
  protein: number;
  weight: number;
}
function sumsOf(items: readonly BatchItem[], ingredients: Ingredients): Sums {
  const sums: Sums = { kcal: 0, protein: 0, weight: 0 };
  for (const { ingredientId, grams } of items) {
    const { per100g, cookedFactor = 1 } = ingredients.get(ingredientId)!;
    sums.kcal += (per100g.kcal * grams) / 100;
    sums.protein += (per100g.protein * grams) / 100;
    sums.weight += grams * cookedFactor;
  }
  return sums;
}
/** The batch as this person would eat it whole. */
const versionFor = (items: readonly BatchItem[], meal: Meal): BatchItem[] =>
  items.filter((item) => !rowIsLeftOut(items, item, meal.without));

function checkBatch(
  { batch, recipe, meals }: Known,
  plan: WeekPlan,
  personById: ReadonlyMap<Id, Person>,
  fixed: Fixed,
  { timeLimits }: Pick<ValidateOptions, 'timeLimits'>,
  fitOf: FitOf,
): Problem[] {
  const problems: Problem[] = [];
  const about = { batchId: batch.id, recipeId: recipe.id };

  let sum = 0;
  for (const guest of plan.guests) if (guest.batchId === batch.id) sum += guestShare(guest, batch.scale);
  for (const meal of meals) sum += meal.share ?? NaN;
  const bad = meals.some((meal) => !((meal.share ?? NaN) >= 0));
  const allFixed = fixed.batch(batch) && meals.length > 0 && meals.every(fixed.meal);
  // What is left of an amount that was fixed before is a fact.
  const tooLittle = !fixed.batch(batch) && sum < 1 - UNASSIGNED_MAX - EPSILON;
  if (bad || sum > 1 + EPSILON || tooLittle)
    problems.push({
      code: 'sharesWrong',
      severity: allFixed ? 'warning' : 'error',
      ...about,
      ...(!bad && { actual: sum }),
      limit: 1,
    });

  for (const meal of meals) {
    const at = { personId: meal.personId, date: meal.date, slot: meal.slot, ...about };
    const severity = fixed.batch(batch) && fixed.meal(meal) ? 'warning' : 'error';
    const days = daysBetween(batch.cookDate, meal.date);
    if (days < 0) problems.push({ code: 'beforeCooking', severity, ...at });
    else if (days > recipe.leftovers.days)
      problems.push({ code: 'tooOld', severity, ...at, actual: days, limit: recipe.leftovers.days });

    const person = personById.get(meal.personId)!;
    const fit = fitOf(recipe, person);
    // Never softened: a label may be an allergy, and avoided food must not reach the plate.
    if (!fit.fits) {
      const foods = fit.because.filter((reason) => reason.ingredientId !== undefined);
      const isExcluded = fit.because.length === 0 || foods.length < fit.because.length;
      if (isExcluded) problems.push({ code: 'excluded', severity: 'error', ...at });
      for (const { ingredientId } of foods)
        problems.push({ code: 'avoided', severity: 'error', ...at, ingredientId: ingredientId! });
    } else
      for (const ingredientId of fit.without)
        if (!meal.without?.includes(ingredientId))
          problems.push({ code: 'avoided', severity: 'error', ...at, ingredientId });
  }

  const limit = timeLimits?.[weekday(batch.cookDate)];
  if (limit !== undefined && recipe.minutes.total > limit && !batch.cooked)
    problems.push({
      code: 'overTime',
      severity: fixed.dish(batch) ? 'warning' : 'error',
      date: batch.cookDate,
      ...about,
      actual: recipe.minutes.total,
      limit,
    });
  return problems;
}

function checkRepetition(
  known: readonly Known[],
  personById: ReadonlyMap<Id, Person>,
  fixed: Fixed,
): Problem[] {
  const problems: Problem[] = [];
  const severityOf = (all: readonly Known[]): Problem['severity'] =>
    all.every((one) => fixed.dish(one.batch)) ? 'warning' : 'error';
  const usual = (one: Known, meal: Meal) => isUsual(meal, one.recipe, personById.get(meal.personId));

  // One pot: at most three times, and not twice a day.
  for (const one of known) {
    const daysOf = new Map<Id, DateStr[]>();
    for (const meal of one.meals)
      daysOf.set(meal.personId, [...(daysOf.get(meal.personId) ?? []), meal.date]);
    for (const [personId, dates] of daysOf) {
      const twice = dates.find((date, at) => dates.indexOf(date) !== at);
      if (dates.length <= MEALS_PER_BATCH && twice === undefined) continue;
      problems.push({
        code: 'repeated',
        severity: severityOf([one]),
        personId,
        ...(twice !== undefined && { date: twice }),
        batchId: one.batch.id,
        recipeId: one.recipe.id,
        actual: dates.length,
        limit: twice === undefined ? MEALS_PER_BATCH : 1,
      });
    }
  }

  const dishes = new Map<Id, Known[]>();
  for (const one of known) {
    if (one.meals.length === 0) continue;
    const id = dishId(one.recipe);
    dishes.set(id, [...(dishes.get(id) ?? []), one]);
  }
  for (const batches of dishes.values()) {
    // People who eat the same dish on a day share one batch.
    for (const [at, one] of batches.entries()) {
      const twin = batches.slice(0, at).find((other) => other.batch.cookDate === one.batch.cookDate);
      if (twin)
        problems.push({
          code: 'repeated',
          severity: severityOf([one, twin]),
          date: one.batch.cookDate,
          batchId: one.batch.id,
          recipeId: one.recipe.id,
          actual: 2,
          limit: 1,
        });
    }
    // A dish that is a dinner is cooked once a week; daily breakfasts of the same dish do not count.
    const isDinner = batches.some((one) => one.meals.some((meal) => meal.slot === 'dinner'));
    if (isDinner) {
      const counted = batches.filter((one) => !one.meals.every((meal) => usual(one, meal)));
      const days = new Set(counted.map((one) => one.batch.cookDate));
      if (days.size > DINNER_BATCHES) {
        const last = counted.at(-1)!;
        problems.push({
          code: 'repeated',
          severity: severityOf(counted),
          batchId: last.batch.id,
          recipeId: last.recipe.id,
          actual: days.size,
          limit: DINNER_BATCHES,
        });
      }
      continue;
    }
    const daysOf = new Map<Id, Map<DateStr, Known>>();
    for (const one of batches)
      for (const meal of one.meals) {
        if (usual(one, meal)) continue;
        const days = daysOf.get(meal.personId) ?? new Map<DateStr, Known>();
        daysOf.set(meal.personId, days.set(meal.date, one));
      }
    for (const [personId, days] of daysOf) {
      if (days.size <= DAYS_PER_DISH) continue;
      const last = [...days.values()].at(-1)!;
      problems.push({
        code: 'repeated',
        severity: severityOf([...days.values()]),
        personId,
        batchId: last.batch.id,
        recipeId: last.recipe.id,
        actual: days.size,
        limit: DAYS_PER_DISH,
      });
    }
  }
  return problems;
}

// ---------------------------------------------------------------- calories and protein

interface DaySum {
  kcal: number;
  protein: number;
  out: number;
  /** Calories with the other portions at their smallest and at their largest. */
  least: number;
  most: number;
  /** Something is out of the plan's hands: a meal out, skipped, missing, eaten or already cooked. */
  isBound: boolean;
  isFree: boolean;
  /** For the most protein possible: what each free meal can add. */
  room: { kcal: number; density: number }[];
  leastProtein: number;
}

function checkIntake(
  dates: readonly DateStr[],
  person: Person,
  hasTarget: boolean,
  mealByKey: ReadonlyMap<string, Meal>,
  known: ReadonlyMap<Id, Known>,
  ingredients: Ingredients,
  fixed: Fixed,
): Problem[] {
  const problems: Problem[] = [];
  const personId = person.id;
  const target = plannedKcal(person);
  let days = 0;
  let sum = 0;
  let sumWithoutExcess = 0;
  let least = 0;
  let most = 0;
  let isExceptional = false;

  for (const date of dates) {
    const day: DaySum = {
      kcal: 0,
      protein: 0,
      out: 0,
      least: 0,
      most: 0,
      isBound: false,
      isFree: false,
      room: [],
      leastProtein: 0,
    };
    let isCounted = false;
    for (const slot of SLOTS) {
      const meal = mealByKey.get(mealKey({ personId, date, slot }));
      if (!meal) {
        if (!(person.slotShares[slot] > 0)) continue;
        problems.push({ code: 'missingMeal', severity: 'error', personId, date, slot });
        day.isBound = true;
      } else if (meal.kind === 'skipped') day.isBound = true;
      else if (meal.kind === 'eatenOut') {
        isCounted = true;
        day.isBound = true;
        if (hasTarget) day.out += outKcal(meal, person);
      } else {
        const one = known.get(meal.batchId ?? '');
        if (!one) {
          day.isBound = true;
          continue;
        }
        isCounted = true;
        problems.push(...addMeal(day, meal, one, person, ingredients, fixed));
      }
    }
    // A day without any food is no part of the week.
    if (!isCounted || !hasTarget) continue;
    const kcal = day.kcal + day.out;
    const low = day.out + day.least;
    const high = day.out + day.most;
    const max = target * (1 + DAY_TOLERANCE);
    const min = target * (1 - DAY_TOLERANCE);
    days += 1;
    sum += kcal;

    let isFact = false;
    if (kcal > max + EPSILON * target || kcal < min - EPSILON * target) {
      const over = kcal > max;
      const atLimit = over ? low > max * (1 - AT_LIMIT) : high < min * (1 + AT_LIMIT);
      isFact = !day.isFree || (day.isBound && atLimit);
      problems.push({
        code: over ? 'dayOver' : 'dayUnder',
        severity: isFact ? 'warning' : 'error',
        personId,
        date,
        actual: kcal,
        limit: over ? max : min,
      });
    }
    isExceptional ||= isFact;
    sumWithoutExcess += isFact ? target : kcal;
    least += isFact || !day.isFree ? kcal : Math.min(kcal, Math.max(min, low));
    most += isFact || !day.isFree ? kcal : Math.max(kcal, Math.min(max, high));

    // The protein of a meal out is unknown, so the minimum shrinks by its part of the day.
    const need = person.proteinMinG * Math.max(0, 1 - day.out / target);
    if (day.protein < need * (1 - PROTEIN_TOLERANCE) - EPSILON) {
      let budget = max - low;
      let best = day.leastProtein;
      for (const { kcal: room, density } of day.room.sort((a, b) => b.density - a.density)) {
        const part = Math.min(Math.max(0, budget), room);
        budget -= part;
        best += part * density;
      }
      const isOnlyFact = !day.isFree || (day.isBound && best < need * (1 + AT_LIMIT));
      problems.push({
        code: 'proteinLow',
        severity: isOnlyFact ? 'warning' : 'error',
        personId,
        date,
        actual: day.protein,
        limit: need,
      });
    }
  }

  const wanted = days * target;
  if (Math.abs(sum - wanted) > (WEEK_TOLERANCE + EPSILON) * wanted) {
    const over = sum > wanted;
    const limit = wanted * (over ? 1 + WEEK_TOLERANCE : 1 - WEEK_TOLERANCE);
    const rest = Math.abs(sumWithoutExcess - wanted) <= (DAY_TOLERANCE + EPSILON) * wanted;
    const cannot = over ? least > limit : most < limit;
    problems.push({
      code: over ? 'weekOver' : 'weekUnder',
      severity: (isExceptional && rest) || cannot ? 'warning' : 'error',
      personId,
      actual: sum,
      limit,
    });
  }
  return problems;
}

/** Adds one meal to the sums of its day and checks the size of the portion. */
function addMeal(
  day: DaySum,
  meal: Meal,
  { batch, recipe, items, whole }: Known,
  person: Person,
  ingredients: Ingredients,
  fixed: Fixed,
): Problem[] {
  const share = meal.share !== undefined && meal.share >= 0 ? meal.share : 0;
  const { kcal, protein, weight } = meal.without?.length
    ? sumsOf(versionFor(items, meal), ingredients)
    : whole;
  day.kcal += kcal * share;
  day.protein += protein * share;

  const all = SERVINGS_AT_SCALE_1 * batch.scale;
  const { min, max: maxServings } = PORTION[meal.slot];
  const max = Math.min(maxServings, weight > 0 ? (PLATE_GRAMS[meal.slot] * all) / weight : Infinity);
  const isFixed = fixed.batch(batch) || fixed.meal(meal);
  if (isFixed) {
    day.least += kcal * share;
    day.most += kcal * share;
    day.leastProtein += protein * share;
    // A dish eaten every day is the household's own choice, others are to fit around it.
    if (!isUsual(meal, recipe, person)) day.isBound = true;
  } else {
    day.isFree = true;
    day.least += (kcal * min) / all;
    day.most += (kcal * Math.max(min, max)) / all;
    day.leastProtein += (protein * min) / all;
    if (kcal > 0) day.room.push({ kcal: (kcal * Math.max(0, max - min)) / all, density: protein / kcal });
  }

  const servings = all * share;
  const isSmall = servings < min * (1 - EPSILON);
  if (!isSmall && servings <= max * (1 + EPSILON)) return [];
  return [
    {
      code: isSmall ? 'portionSmall' : 'portionLarge',
      severity: isFixed ? 'warning' : 'error',
      personId: person.id,
      date: meal.date,
      slot: meal.slot,
      batchId: batch.id,
      recipeId: recipe.id,
      actual: servings,
      limit: isSmall ? min : max,
    },
  ];
}

// ---------------------------------------------------------------- freshness and the freezer

/** Whether all food lasts until it is eaten, counted from the trip, for whatever is not at home. */
function checkFreshness(
  plan: WeekPlan,
  people: readonly Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  opts: ValidateOptions,
): Problem[] {
  const usable = new Set(
    plan.batches
      .filter((batch) => batch.scale > 0 && isKnown({ recipes, ingredients }, batch.recipeId))
      .map((batch) => batch.id),
  );
  const checked: WeekPlan = { ...plan, batches: plan.batches.filter((batch) => usable.has(batch.id)) };
  const { tripDay = plan.shoppingDay, freezerGrams = Infinity, from } = opts;
  const start = tripDay !== null && tripDay < plan.shoppingDay ? tripDay : plan.shoppingDay;
  const { byIngredient, shoppingDay, space, wantedSpace } = decide({
    plan: checked,
    open: [],
    stock: opts.stock ?? [],
    recipes,
    ingredients,
    today: from !== undefined && from > start ? from : start,
    freezerGrams,
    tripDay,
  });

  const personById = new Map(people.map((person) => [person.id, person]));
  const fixed = fixedParts(opts.keep, from);
  const batchOf = new Map(checked.batches.map((batch) => [batch.id, batch]));
  const mealsOf = (batchId: Id) =>
    checked.meals.filter((meal) => meal.kind === 'batch' && meal.batchId === batchId);
  const isUsualBatch = (batchId: Id): boolean => {
    const recipe = recipes.get(batchOf.get(batchId)!.recipeId)!;
    const meals = mealsOf(batchId);
    return meals.length > 0 && meals.every((meal) => isUsual(meal, recipe, personById.get(meal.personId)));
  };

  const problems: Problem[] = [];
  const garnishes: Use[] = [];
  const onDay: Use[] = [];
  /** Batches that need the freezer, and those among them that it refused. */
  const freezing = new Set<Id>();
  const refused = new Set<Id>();

  const stale = (use: Use): Problem => {
    const batch = batchOf.get(use.batchId)!;
    const isRawAnimal = ingredients.get(use.ingredientId)!.rawAnimal;
    return {
      code: 'notFresh',
      severity: fixed.dish(batch) && !isRawAnimal ? 'warning' : 'error',
      date: batch.cookDate,
      batchId: batch.id,
      recipeId: batch.recipeId,
      ingredientId: use.ingredientId,
    };
  };

  for (const { ingredient, served, unserved, noFreeze } of byIngredient) {
    const frozenGoods = isFrozenGoods(ingredient);
    for (const { use, freeze } of served.taken) if (freeze) freezing.add(use.batchId);
    for (const use of unserved) {
      if (waitsForNextTrip(use, served.unserved, frozenGoods)) continue;
      const how = keeping(ingredient, use.raw, use.garnish, use.day - shoppingDay);
      const isRefused = how === 'freeze' && (noFreeze || use.noFreeze);
      if (frozenGoods || how === 'freeze') freezing.add(use.batchId);
      if (how === 'fresh' || (how === 'freeze' && !isRefused)) continue;
      if (how === 'garnish') garnishes.push(use);
      // The dish of every day stays: what does not keep for it is bought on the day.
      else if (isUsualBatch(use.batchId) && !ingredient.rawAnimal && !frozenGoods) onDay.push(use);
      else if (isRefused) refused.add(use.batchId);
      else problems.push(stale(use));
    }
  }

  // Too much of a dish cannot be left out or bought on the day.
  const garnishKcal = new Map<Id, number>();
  for (const use of garnishes) {
    const { per100g, edibleShare } = ingredients.get(use.ingredientId)!;
    const kcal = (per100g.kcal * use.grams * edibleShare) / 100;
    garnishKcal.set(use.batchId, (garnishKcal.get(use.batchId) ?? 0) + kcal);
  }
  for (const use of garnishes) {
    const batch = batchOf.get(use.batchId)!;
    const { kcal: whole } = sumsOf(
      batchItems(recipes.get(batch.recipeId)!, batch.scale, ingredients),
      ingredients,
    );
    const isMost = garnishKcal.get(use.batchId)! > BUY_ON_DAY_MAX * whole;
    if (isMost && !isUsualBatch(use.batchId)) problems.push(stale(use));
    else onDay.push(use);
  }
  for (const use of onDay) problems.push(...buyOnDay(use, batchOf.get(use.batchId)!, mealsOf(use.batchId)));

  function buyOnDay(use: Use, batch: Batch, meals: readonly Meal[]): Problem[] {
    const about = {
      code: 'buyOnDay',
      severity: 'warning' as const,
      date: batch.cookDate,
      batchId: batch.id,
      recipeId: batch.recipeId,
      ingredientId: use.ingredientId,
    };
    const items = batchItems(recipes.get(batch.recipeId)!, batch.scale, ingredients);
    const byPerson = new Map<Id, Problem>();
    for (const meal of meals) {
      const eaten = versionFor(items, meal).filter(
        (item) => item.ingredientId === use.ingredientId && !!item.raw === use.raw,
      );
      if (eaten.length === 0) continue;
      const kcal = sumsOf(eaten, ingredients).kcal * (meal.share ?? 0);
      const same = byPerson.get(meal.personId);
      if (same) same.actual! += kcal;
      else byPerson.set(meal.personId, { ...about, personId: meal.personId, slot: meal.slot, actual: kcal });
    }
    // Only guests take it.
    return byPerson.size > 0 ? [...byPerson.values()] : [about];
  }

  const isOver = space > freezerGrams + EPSILON;
  if (isOver || refused.size > 0) {
    for (const batchId of new Set([...refused, ...freezing])) {
      if (!isOver && !refused.has(batchId) && isUsualBatch(batchId)) continue;
      const batch = batchOf.get(batchId)!;
      problems.push({
        code: 'freezerFull',
        severity: 'error',
        date: batch.cookDate,
        batchId,
        recipeId: batch.recipeId,
        actual: wantedSpace,
        limit: freezerGrams,
      });
    }
  }
  return problems;
}
