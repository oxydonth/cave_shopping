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
import { decide, keeping, waitsForNextTrip, type Decision, type Use } from './allocation.ts';
import { daysBetween, weekDates } from './days.ts';
import { fitFor, isExcluded, lactoseRows, leftOffPlate, type Fit } from './fit.ts';
import { fixedParts, isKnown, isUsual, unknownDishes, type Fixed } from './fixed.ts';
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
  ROUNDING,
  SHARE_TOLERANCE,
  SERVINGS_AT_SCALE_1,
  SLOTS,
  UNASSIGNED_MAX,
  WEEK_TOLERANCE,
  plannedKcal,
  BOUNDS,
} from './limits.ts';
import {
  batchItems,
  dishId,
  edibleGramsPerPiece,
  guestShare,
  isAmount,
  isScale,
  mealKey,
  outKcal,
  rowIsLeftOut,
  type BatchItem,
} from './nutrition.ts';
import { isFrozenGoods } from './place.ts';
import { potOf, recipeFood, type PotRow } from './pot.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;

export interface ValidateOptions {
  /** The day the food is bought, if not the plan's `shoppingDay`; null = no trip, all must be at home. */
  tripDay?: DateStr | null;
  /** While the shops are closed, the first day on which food can be bought, see `WeekInput`. */
  nextOpenDay?: DateStr | undefined;
  /** The whole stock, food for the plans in `open` included. */
  stock?: StockItem[];
  /**
   * Other plans with uncooked batches. Without them the check cannot know that this trip also brings
   * the older week's last dinner, and what of the stock is reserved. `[]` if there is no other plan.
   */
  open: readonly WeekPlan[];
  /** Uses before it are over, and the trip is not earlier. */
  today: DateStr;
  /** Without it there is no limit. */
  freezerGrams?: number;
  /** Fixed amounts, as for `setPortions`: problems that only they cause are warnings. */
  keep?: Keep;
  from?: DateStr;
  /** Meals of today that are known to be eaten, see `WeekInput`. */
  eaten?: readonly string[];
  /** Adds the checks `overTime` and `cookDaysOver`. */
  timeLimits?: WeekInput['timeLimits'];
  cookDays?: number;
}

/** For rounding errors only. */
const EPSILON = 1e-6;
/** Grams. */
const LEAST_MISSED = 0.5;
/**
 * Part of the target. Whole pieces make the bounds of a day coarse; this near to the best that can be
 * reached counts as reached.
 */
const AT_LIMIT = 0.015;
/** Finds the size of a full plate to a thousandth of a serving. */
const HALVINGS = 10;
/** The same for protein, where the solver does not try every mixture of the meals. */
const PROTEIN_AT_LIMIT = 0.05;
/** Protein is measured less exactly than calories, a missing hundredth of a per cent is no problem. */
const PROTEIN_TOLERANCE = 1e-4;

/** `badInput` for targets that cannot be planned with, `targetLow` for unusually low ones. */
export function checkPeople(people: readonly Person[]): Problem[] {
  const problems: Problem[] = [];
  for (const person of people) {
    const { id: personId, dailyKcal, bufferKcal, proteinMinG } = person;
    const shares = SLOTS.map((slot) => person.slotShares[slot]);
    const isGood =
      dailyKcal >= BOUNDS.dailyKcal.min &&
      dailyKcal <= BOUNDS.dailyKcal.max &&
      bufferKcal >= 0 &&
      bufferKcal < BUFFER_MAX * dailyKcal &&
      isAmount(proteinMinG) &&
      shares.every(isAmount) &&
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

const keeps = (days: number): boolean => days >= 0 && days <= BOUNDS.days;
export const isGuests = (servings: number): boolean => servings > 0 && servings <= BOUNDS.guests;

/** Whether every number of a dish and its foods can be calculated with. */
export function isSound(recipe: Recipe, ingredients: Ingredients): boolean {
  if (!isAmount(recipe.minutes.total) || !keeps(recipe.leftovers.days)) return false;
  for (const { ingredientId, grams } of recipe.items) {
    const food = ingredients.get(ingredientId)!;
    const { per100g, edibleShare, keepsDays } = food;
    if (!(grams >= 0 && grams <= BOUNDS.rowGrams)) return false;
    if (!isAmount(per100g.kcal) || !isAmount(per100g.protein)) return false;
    if (!(edibleShare > 0 && edibleShare <= 1)) return false;
    if (food.cookedFactor !== undefined && !isAmount(food.cookedFactor)) return false;
    if (food.gramsPerPiece !== undefined && !isAmount(food.gramsPerPiece)) return false;
    if (food.pieceStep !== undefined && !isAmount(food.pieceStep)) return false;
    const perPiece = edibleGramsPerPiece(food);
    if (perPiece !== null && !(grams <= BOUNDS.pieces * perPiece * food.pieceStep!)) return false;
    if (
      food.packs.some((pack) => pack.grams !== 0 && !(pack.grams >= BOUNDS.packGrams && isAmount(pack.grams)))
    )
      return false;
    const largest = Math.max(0, ...food.packs.map((pack) => pack.grams));
    if (largest > 0 && !(grams / edibleShare <= BOUNDS.packs * largest)) return false;
    if (!keeps(keepsDays.closed) || !keeps(keepsDays.opened)) return false;
    if (keepsDays.frozen !== undefined && !keeps(keepsDays.frozen)) return false;
  }
  return true;
}

/** Settings that are no number would switch their check off, so they are named. */
export function checkOptions({ freezerGrams, cookDays, timeLimits, stock }: ValidateOptions): Problem[] {
  const problems: Problem[] = [];
  const minutes = Object.values(timeLimits ?? {});
  for (const value of [freezerGrams, cookDays, ...minutes])
    if (value !== undefined && !(value >= 0))
      problems.push({ code: 'badInput', severity: 'error', actual: value });
  for (const { grams, ingredientId } of stock ?? [])
    if (!isAmount(grams)) problems.push({ code: 'badInput', severity: 'error', ingredientId, actual: grams });
  return problems;
}

/** Checks a finished week with its own sums. */
export function validateWeek(
  plan: WeekPlan,
  people: Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  opts: ValidateOptions,
): Problem[] {
  return [
    ...checkOptions(opts),
    ...checkWeek(plan, people, recipes, ingredients, opts),
    ...checkFreshness(plan, people, recipes, ingredients, opts),
    // Their food is not reserved, so this week may use it.
    ...unknownDishes(opts.open, recipes, ingredients, opts.today).map(
      ({ batchId, recipeId, cookDate }): Problem => ({
        code: 'unknownId',
        severity: 'warning',
        date: cookDate,
        batchId,
        recipeId,
      }),
    ),
  ];
}

// ---------------------------------------------------------------- all but freshness

interface Known {
  batch: Batch;
  /** As the pot is cooked, `Batch.swaps` applied. */
  recipe: Recipe;
  items: BatchItem[];
  whole: Sums;
  meals: Meal[];
  /** The part that nobody was given. */
  rest: number;
}
type FitOf = (recipe: Recipe, person: Person) => Fit;

/**
 * Everything that depends on plan, people and recipes only. For many weeks with the same recipes,
 * `fitOf` can be a cached `fitFor`, and `isChecked` tells which pots are known to be sound.
 */
export function checkWeek(
  plan: WeekPlan,
  people: readonly Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  opts: Pick<ValidateOptions, 'keep' | 'from' | 'eaten' | 'timeLimits' | 'cookDays'> = {},
  fitOf: FitOf = (recipe, person) => fitFor(recipe, person, ingredients),
  isChecked: (batch: Batch) => boolean = () => false,
): Problem[] {
  const problems = checkPeople(people);
  const fixed = fixedParts(opts.keep, opts.from, opts.eaten);
  const personById = new Map(people.map((person) => [person.id, person]));
  const dates = weekDates(plan.weekStart);
  const known = new Map<Id, Known>();
  const unknown = new Set<Id>();

  for (const batch of plan.batches) {
    const isBad = known.has(batch.id) || !isScale(batch.scale);
    const isGood = isChecked(batch);
    if (!isGood && !isKnown({ recipes, ingredients }, batch)) {
      const { id: batchId, recipeId } = batch;
      // Nothing to choose here: whoever knows the dish has given it its amount.
      const severity = fixed.dish(batch) && !isBad ? 'warning' : 'error';
      problems.push({ code: 'unknownId', severity, batchId, recipeId });
      unknown.add(batchId);
      continue;
    }
    if (isBad) {
      problems.push({ code: 'badInput', severity: 'error', batchId: batch.id, actual: batch.scale });
      continue;
    }
    const recipe = potOf(recipes, batch)!;
    if (!isGood && !isSound(recipe, ingredients)) {
      problems.push({ code: 'badInput', severity: 'error', batchId: batch.id, recipeId: recipe.id });
      continue;
    }
    const items = batchItems(recipe, batch.scale, ingredients);
    known.set(batch.id, { batch, recipe, items, whole: sumsOf(items, ingredients), meals: [], rest: 0 });
  }

  const mealByKey = new Map<string, Meal>();
  for (const meal of plan.meals) {
    const at = { personId: meal.personId, date: meal.date, slot: meal.slot };
    if (!personById.has(meal.personId)) problems.push({ code: 'unknownId', severity: 'error', ...at });
    else if (mealByKey.has(mealKey(meal)) || meal.date < plan.weekStart || meal.date > dates.at(-1)!)
      problems.push({ code: 'badInput', severity: 'error', ...at });
    else {
      mealByKey.set(mealKey(meal), meal);
      if (meal.kind === 'eatenOut' && meal.kcalAssumed !== undefined && !isAmount(meal.kcalAssumed))
        problems.push({ code: 'badInput', severity: 'error', ...at, actual: meal.kcalAssumed });
      if (meal.kind !== 'batch') continue;
      const batch = known.get(meal.batchId ?? '');
      if (batch) batch.meals.push(meal);
      // A batch that exists but cannot be calculated has been named above.
      else if (!plan.batches.some((one) => one.id === meal.batchId))
        problems.push({ code: 'unknownId', severity: 'error', ...at, batchId: meal.batchId ?? '' });
    }
  }

  problems.push(...checkGuests(plan, known));
  for (const one of known.values())
    problems.push(...checkBatch(one, plan, personById, ingredients, fixed, opts, fitOf));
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
    problems.push(...checkIntake(dates, person, hasTarget, mealByKey, known, unknown, ingredients, fixed));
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
    else if (!isGuests(servings) && !(servings === 0 && known.get(batchId)?.batch.marked))
      problems.push({ code: 'badInput', severity: 'error', date, slot, batchId });
    else if (known.has(batchId)) {
      const { batch, recipe, meals } = known.get(batchId)!;
      // They eat with the household, so from a pot that is on the table then.
      if (!meals.some((meal) => meal.date === date && meal.slot === slot))
        problems.push({ code: 'guestsAlone', severity: 'warning', date, slot, batchId, recipeId: recipe.id });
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
  one: Known,
  plan: WeekPlan,
  personById: ReadonlyMap<Id, Person>,
  ingredients: Ingredients,
  fixed: Fixed,
  { timeLimits }: Pick<ValidateOptions, 'timeLimits'>,
  fitOf: FitOf,
): Problem[] {
  const problems: Problem[] = [];
  const { batch, recipe, meals } = one;
  const about = { batchId: batch.id, recipeId: recipe.id };
  // Existing plans may still hold such a dish, a new batch should not.
  if (recipe.retired && !fixed.dish(batch) && meals.length > 0)
    problems.push({ code: 'retired', severity: 'warning', ...about });

  let sum = 0;
  for (const guest of plan.guests) if (guest.batchId === batch.id) sum += guestShare(guest, batch.scale);
  for (const meal of meals) sum += meal.share ?? NaN;
  one.rest = sum < 1 ? 1 - sum : 0;
  const bad = meals.some((meal) => !((meal.share ?? NaN) >= 0));
  // Given by the mark of the pot: it stays, like what is past.
  const isGiven = (meal: Meal) => fixed.meal(meal) || !!batch.marked?.includes(mealKey(meal));
  const allFixed = fixed.batch(batch) && meals.length > 0 && meals.every(isGiven);
  // Somebody eats of a marked pot and gets nothing: it was handed out.
  const nothing =
    !!batch.marked &&
    (meals.some((meal) => (meal.share ?? NaN) <= SHARE_TOLERANCE) ||
      plan.guests.some((guest) => guest.batchId === batch.id && guest.servings <= SHARE_TOLERANCE));
  // What is left of an amount that was fixed before is a fact.
  const tooLittle = !fixed.batch(batch) && sum < 1 - UNASSIGNED_MAX - SHARE_TOLERANCE;
  if (bad || sum > 1 + SHARE_TOLERANCE || tooLittle || nothing)
    problems.push({
      code: 'sharesWrong',
      severity: allFixed ? 'warning' : 'error',
      ...about,
      ...(!bad && { actual: sum }),
      limit: 1,
    });

  for (const meal of meals) {
    const at = { personId: meal.personId, date: meal.date, slot: meal.slot, ...about };
    const severity = fixed.batch(batch) && isGiven(meal) ? 'warning' : 'error';
    const days = daysBetween(batch.cookDate, meal.date);
    if (days < 0) problems.push({ code: 'beforeCooking', severity, ...at });
    else if (days > recipe.leftovers.days)
      problems.push({ code: 'tooOld', severity, ...at, actual: days, limit: recipe.leftovers.days });

    // Leftovers of a dinner make a lunch.
    const isLeftover = meal.slot === 'lunch' && days > 0 && recipe.slots.includes('dinner');
    if (!recipe.slots.includes(meal.slot) && !isLeftover)
      problems.push({ code: 'wrongSlot', severity: fixed.dish(batch) ? 'warning' : 'error', ...at });

    const person = personById.get(meal.personId)!;
    const fit = fitOf(recipe, person);
    const isPast = fixed.eaten(meal);
    const lactose = lactoseRows(recipe, person, ingredients);
    if (!isPast) problems.push(...checkWithout(meal, recipe, fit, lactose, at));
    // A label may be an allergy: softened only for what is known to be eaten. Avoided food must not reach
    // the plate, but what is in a pot that is ready can only be told.
    const forTaste = isPast ? 'warning' : 'error';
    // Lactose is a matter of health too, also in a pot that is ready.
    if (lactose.length > 0) {
      const served = lactose.filter((row) => !rowIsLeftOut(recipe.items, row, meal.without));
      for (const ingredientId of new Set(served.map((row) => row.ingredientId)))
        problems.push({ code: 'lactose', severity: forTaste, ...at, ingredientId });
    }
    const isNamed = (id: Id) => lactose.some((row) => row.ingredientId === id || recipeFood(row) === id);
    if (!fit.fits) {
      if (isExcluded(recipe, person, ingredients))
        problems.push({ code: 'excluded', severity: forTaste, ...at });
      const isReady = fixed.ready(batch);
      const off = isReady ? leftOffPlate(recipe, person, ingredients) : [];
      for (const { ingredientId } of fit.because) {
        if (ingredientId === undefined || isNamed(ingredientId)) continue;
        const rows = recipe.items.filter((row) => row.ingredientId === ingredientId);
        if (rows.every((row) => row.plate && off.includes(recipeFood(row)))) continue;
        problems.push({ code: 'avoided', severity: isReady ? 'warning' : forTaste, ...at, ingredientId });
      }
      for (const ingredientId of off)
        if (!meal.without?.includes(ingredientId) && !isNamed(ingredientId))
          problems.push({ code: 'avoided', severity: forTaste, ...at, ingredientId });
    } else
      for (const ingredientId of fit.without)
        if (!meal.without?.includes(ingredientId) && !isNamed(ingredientId))
          problems.push({ code: 'avoided', severity: forTaste, ...at, ingredientId });
  }

  const limit = timeLimits?.[weekday(batch.cookDate)];
  const isEveryDay =
    meals.length > 0 && meals.every((meal) => isUsual(meal, recipe, personById.get(meal.personId)));
  if (limit !== undefined && recipe.minutes.total > limit && !batch.cooked)
    problems.push({
      code: 'overTime',
      severity: fixed.dish(batch) || isEveryDay ? 'warning' : 'error',
      date: batch.cookDate,
      ...about,
      actual: recipe.minutes.total,
      limit,
    });
  return problems;
}

/** `without` must name food that is added on the plate; what is in the pot would be eaten all the same. */
function checkWithout(
  meal: Meal,
  recipe: Recipe,
  fit: Fit,
  lactose: readonly PotRow[],
  at: Partial<Problem>,
): Problem[] {
  const problems: Problem[] = [];
  for (const ingredientId of new Set(meal.without)) {
    const onPlate = recipe.items.some((row) => row.plate && recipeFood(row) === ingredientId);
    if (!onPlate) problems.push({ code: 'badInput', severity: 'error', ...at, ingredientId });
    else if (
      fit.fits &&
      !fit.without.includes(ingredientId) &&
      !lactose.some((row) => recipeFood(row) === ingredientId)
    )
      problems.push({ code: 'needlessWithout', severity: 'warning', ...at, ingredientId });
  }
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
    // Nor is it eaten from two batches on a day, by one person or by two; one batch, and two of the
    // same day, have been checked above.
    const eatenOn = new Map<DateStr, Meal & { one: Known }>();
    for (const one of batches.length > 1 ? batches : [])
      for (const meal of one.meals) {
        const { personId, date } = meal;
        const other = eatenOn.get(date);
        eatenOn.set(date, { ...meal, one });
        if (!other || other.one === one) continue;
        const isSamePerson = other.personId === personId;
        if (!isSamePerson && other.one.batch.cookDate === one.batch.cookDate) continue;
        problems.push({
          code: 'repeated',
          severity: severityOf([one, other.one]),
          ...(isSamePerson && { personId }),
          date,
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

/** One meal as it is planned, and whether its portion is still to be chosen. */
interface Eaten {
  meal: Meal;
  one: Known;
  kcal: number;
  protein: number;
  isFree: boolean;
}
interface DaySum {
  kcal: number;
  protein: number;
  out: number;
  eaten: Eaten[];
  /** Something is out of the plan's hands: a meal out, skipped, missing, eaten or already cooked. */
  isBound: boolean;
  isFree: boolean;
  /** Worked out only when needed. */
  reach?: DayReach;
}

function checkIntake(
  dates: readonly DateStr[],
  person: Person,
  hasTarget: boolean,
  mealByKey: ReadonlyMap<string, Meal>,
  known: ReadonlyMap<Id, Known>,
  unknown: ReadonlySet<Id>,
  ingredients: Ingredients,
  fixed: Fixed,
): Problem[] {
  const problems: Problem[] = [];
  const personId = person.id;
  const target = plannedKcal(person);
  const max = target * (1 + DAY_TOLERANCE);
  const min = target * (1 - DAY_TOLERANCE);
  const days: DaySum[] = [];
  let sum = 0;
  let sumWithoutExcess = 0;
  const exceptional = new Set<DaySum>();

  for (const date of dates) {
    const day: DaySum = { kcal: 0, protein: 0, out: 0, eaten: [], isBound: false, isFree: false };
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
          // As a meal out: the others keep their size.
          if (hasTarget && unknown.has(meal.batchId ?? '')) {
            isCounted = true;
            day.out += outKcal(meal, person);
          }
          continue;
        }
        isCounted = true;
        problems.push(...addMeal(day, meal, one, person, ingredients, fixed));
      }
    }
    // A day without any food is no part of the week.
    if (!isCounted || !hasTarget) continue;
    const kcal = day.kcal + day.out;
    days.push(day);
    sum += kcal;

    let isFact = false;
    if (kcal > max + EPSILON * target || kcal < min - EPSILON * target) {
      const over = kcal > max;
      // Only what cannot be helped is a fact: a meal out does not excuse large portions beside it.
      isFact = !day.isFree;
      if (!isFact && day.isBound) {
        const { low, high } = reachOfDay(day, ingredients, fixed);
        const excess = over ? kcal - Math.max(low, max) : Math.min(high, min) - kcal;
        isFact = excess <= AT_LIMIT * target;
      }
      if (isFact) exceptional.add(day);
      problems.push({
        code: over ? 'dayOver' : 'dayUnder',
        severity: isFact ? 'warning' : 'error',
        personId,
        date,
        actual: kcal,
        limit: over ? max : min,
      });
    }
    sumWithoutExcess += isFact ? target : kcal;

    // The protein of a meal out is unknown, so the minimum shrinks by its part of the day.
    const need = person.proteinMinG * Math.max(0, 1 - day.out / target);
    if (day.protein < need * (1 - PROTEIN_TOLERANCE) - EPSILON) {
      let isOnlyFact = !day.isFree;
      if (!isOnlyFact && day.isBound) {
        const best = mostProtein(reachOfDay(day, ingredients, fixed), max);
        isOnlyFact = day.protein >= Math.min(best, need) * (1 - PROTEIN_AT_LIMIT);
      }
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

  const wanted = days.length * target;
  if (Math.abs(sum - wanted) > (WEEK_TOLERANCE + EPSILON) * wanted) {
    const over = sum > wanted;
    const limit = wanted * (over ? 1 + WEEK_TOLERANCE : 1 - WEEK_TOLERANCE);
    const rest = Math.abs(sumWithoutExcess - wanted) <= (DAY_TOLERANCE + EPSILON) * wanted;
    let isFact = exceptional.size > 0 && rest;
    // Fixed days can put the week out of reach; then the free ones must have done what they can.
    if (!isFact && days.some((day) => day.isBound || !day.isFree)) {
      let best = 0;
      for (const day of days) {
        const kcal = day.kcal + day.out;
        if (exceptional.has(day) || !day.isFree) best += kcal;
        else {
          const { low, high } = reachOfDay(day, ingredients, fixed);
          best += over ? Math.min(kcal, Math.max(min, low)) : Math.max(kcal, Math.min(max, high));
        }
      }
      isFact = (over ? best > limit : best < limit) && Math.abs(sum - best) <= AT_LIMIT * target;
    }
    problems.push({
      code: over ? 'weekOver' : 'weekUnder',
      severity: isFact ? 'warning' : 'error',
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
  one: Known,
  person: Person,
  ingredients: Ingredients,
  fixed: Fixed,
): Problem[] {
  const { batch, recipe } = one;
  const share = meal.share !== undefined && meal.share >= 0 ? meal.share : 0;
  const whole = wholeFor(one, meal, ingredients);
  const kcal = whole.kcal * share;
  const protein = whole.protein * share;
  const servings = SERVINGS_AT_SCALE_1 * batch.scale * share;
  // A dish eaten every day is the household's own choice, others are to fit around it.
  const isChosen = isUsual(meal, recipe, person);
  const usual = isChosen && meal.slot !== 'dinner' ? person.usual[meal.slot]!.servings : NaN;
  const isFixed = fixed.meal(meal) || Math.abs(servings - usual) <= ROUNDING * usual;
  day.kcal += kcal;
  day.protein += protein;
  day.eaten.push({ meal, one, kcal, protein, isFree: !isFixed });
  if (!isFixed) day.isFree = true;
  if (isFixed ? !isChosen : fixed.batch(batch)) day.isBound = true;

  const { min } = PORTION[meal.slot];
  const max = largestPortion(meal, batch, whole);
  const isSmall = servings < min * (1 - ROUNDING);
  if (!isSmall && servings <= max * (1 + ROUNDING)) return [];
  // Of an amount that is fixed too little can be left, but nobody has to take too much.
  const isFact = isFixed || (isSmall && fixed.batch(batch));
  return [
    {
      code: isSmall ? 'portionSmall' : 'portionLarge',
      severity: isFact ? 'warning' : 'error',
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

const wholeFor = (one: Known, meal: Meal, ingredients: Ingredients): Sums =>
  meal.without?.length ? sumsOf(versionFor(one.items, meal), ingredients) : one.whole;

/** Servings, limited by their number or by the weight on the plate. */
function largestPortion(meal: Meal, batch: Batch, whole: Sums): number {
  const all = SERVINGS_AT_SCALE_1 * batch.scale;
  const byWeight = whole.weight > 0 ? (PLATE_GRAMS[meal.slot] * all) / whole.weight : Infinity;
  return Math.min(PORTION[meal.slot].max, byWeight);
}

/** What a meal can be at its smallest and at its largest while everything else stays. */
interface Reach {
  least: { kcal: number; protein: number };
  most: { kcal: number; protein: number };
}

function reachOf({ meal, one, kcal, protein, isFree }: Eaten, ingredients: Ingredients, fixed: Fixed): Reach {
  const now = { kcal, protein };
  if (!isFree) return { least: now, most: now };
  const { batch, recipe, items, rest } = one;
  const whole = wholeFor(one, meal, ingredients);
  const all = SERVINGS_AT_SCALE_1 * batch.scale;
  const servings = all * (meal.share ?? 0);
  const { min, max } = PORTION[meal.slot];
  const isFixedPot = fixed.batch(batch);
  if (isFixedPot || items.every((item) => item.pieces === undefined)) {
    // Of a fixed amount nobody can get more than what is left.
    const smallest = isFixedPot ? Math.min(min, servings) : min;
    const possible = largestPortion(meal, batch, whole);
    const largest = Math.max(smallest, isFixedPot ? Math.min(possible, servings + rest * all) : possible);
    const at = (size: number) => ({ kcal: (whole.kcal * size) / all, protein: (whole.protein * size) / all });
    return { least: at(smallest), most: at(largest) };
  }
  // Whole pieces grow in steps, and the next one may be too much for the plate. Between two steps the
  // plate only grows with the portion, so the ends count, and the size at which it is full.
  const others = all - servings;
  const plateAt = (size: number): Sums => {
    const cooked = batchItems(recipe, (size + others) / SERVINGS_AT_SCALE_1, ingredients);
    const sums = sumsOf(versionFor(cooked, meal), ingredients);
    const share = size / (size + others);
    return { kcal: sums.kcal * share, protein: sums.protein * share, weight: sums.weight * share };
  };
  const limit = PLATE_GRAMS[meal.slot];
  let least: Reach['least'] = now;
  let most: Reach['most'] = now;
  const steps = [min, ...pieceSteps(recipe, ingredients, min + others, max + others), max + others];
  for (let at = 0; at + 1 < steps.length; at++) {
    let low = at === 0 ? min : steps[at]! - others + EPSILON;
    let high = steps[at + 1]! - others - (at + 2 < steps.length ? EPSILON : 0);
    const first = plateAt(low);
    if (first.weight > limit) continue;
    let last = plateAt(high);
    for (let round = 0; last.weight > limit && round < HALVINGS; round++) {
      const middle = (low + high) / 2;
      const there = plateAt(middle);
      if (there.weight > limit) high = middle;
      else low = middle;
      if (round === HALVINGS - 1) last = plateAt(low);
    }
    if (first.kcal < least.kcal) least = first;
    if (last.weight <= limit && last.kcal > most.kcal) most = last;
  }
  return { least, most };
}

/** Servings of the whole batch, between two sizes, at which a food gets another piece. */
function pieceSteps(recipe: Recipe, ingredients: Ingredients, from: number, to: number): number[] {
  const steps: number[] = [];
  for (const { ingredientId, grams } of recipe.items) {
    const ingredient = ingredients.get(ingredientId)!;
    const perPiece = edibleGramsPerPiece(ingredient);
    if (perPiece === null || !(grams > 0)) continue;
    const perServing = grams / perPiece / ingredient.pieceStep! / SERVINGS_AT_SCALE_1;
    for (let n = Math.ceil(from * perServing - 0.5); (n + 0.5) / perServing < to; n++)
      if ((n + 0.5) / perServing > from) steps.push((n + 0.5) / perServing);
  }
  return steps.sort((a, b) => a - b);
}

interface DayReach {
  low: number;
  high: number;
  meals: Reach[];
}
function reachOfDay(day: DaySum, ingredients: Ingredients, fixed: Fixed): DayReach {
  if (day.reach) return day.reach;
  const meals = day.eaten.map((one) => reachOf(one, ingredients, fixed));
  day.reach = {
    low: meals.reduce((sum, meal) => sum + meal.least.kcal, day.out),
    high: meals.reduce((sum, meal) => sum + meal.most.kcal, day.out),
    meals,
  };
  return day.reach;
}

/** The most protein within the calories of the day: the smallest portions, then the densest first. */
function mostProtein({ low, meals }: DayReach, max: number): number {
  let budget = Math.max(0, max - low);
  let best = meals.reduce((sum, meal) => sum + meal.least.protein, 0);
  const room = meals.flatMap(({ least, most }) => {
    const kcal = most.kcal - least.kcal;
    return kcal > EPSILON ? [{ kcal, density: (most.protein - least.protein) / kcal }] : [];
  });
  for (const { kcal, density } of room.sort((a, b) => b.density - a.density)) {
    const part = Math.min(budget, kcal);
    budget -= part;
    best += part * density;
  }
  return best;
}

// ---------------------------------------------------------------- freshness and the freezer

/** Whether all food lasts until it is eaten, counted from the trip, for whatever is not at home. */
export function checkFreshness(
  plan: WeekPlan,
  people: readonly Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  opts: ValidateOptions,
): Problem[] {
  const usable = (one: WeekPlan): WeekPlan => ({
    ...one,
    batches: one.batches.filter(
      (batch) =>
        isScale(batch.scale) &&
        isKnown({ recipes, ingredients }, batch) &&
        isSound(potOf(recipes, batch)!, ingredients),
    ),
    guests: one.guests.filter((guest) => isGuests(guest.servings)),
  });
  const checked = usable(plan);
  const { freezerGrams = Infinity, from, nextOpenDay = '' } = opts;
  const { tripDay: wanted = plan.shoppingDay } = opts;
  // While the shops are closed nothing is bought: not for the week, and not on the day.
  const tripDay = wanted !== null && wanted < nextOpenDay ? nextOpenDay : wanted;
  const others = opts.open.map(usable);
  const decideFor = (one: WeekPlan) =>
    decide({
      plan: one,
      open: others,
      stock: (opts.stock ?? []).filter((item) => isAmount(item.grams)),
      recipes,
      ingredients,
      today: opts.today,
      freezerGrams,
      tripDay,
    });
  const { byIngredient, shoppingDay, space, wantedSpace } = decideFor(checked);

  const problems: Problem[] = [];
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

  // Nor may a dish take what another plan needs before the shops open.
  if (opts.today < nextOpenDay && opts.open.length > 0) {
    const missedBy = (all: readonly Decision[]) => {
      const grams = new Map<Id, number>();
      for (const { ingredient, served } of all)
        for (const use of served.unserved)
          if (!use.own && use.date < nextOpenDay)
            grams.set(ingredient.id, (grams.get(ingredient.id) ?? 0) + use.grams);
      return grams;
    };
    const missed = missedBy(byIngredient);
    if (missed.size > 0) {
      const alone = missedBy(decideFor({ ...checked, batches: [], meals: [], guests: [] }).byIngredient);
      for (const { ingredient, served } of byIngredient) {
        if ((missed.get(ingredient.id) ?? 0) <= (alone.get(ingredient.id) ?? 0) + LEAST_MISSED) continue;
        const takers = served.taken.filter(({ use }) => use.own && use.date < nextOpenDay);
        for (const batchId of new Set(takers.map(({ use }) => use.batchId)))
          problems.push({
            ...stale(takers.find(({ use }) => use.batchId === batchId)!.use),
            code: 'shopsClosed',
          });
      }
    }
  }

  for (const { ingredient, served, unserved, noFreeze } of byIngredient) {
    const frozenGoods = isFrozenGoods(ingredient);
    for (const { use, freeze } of served.taken) if (freeze && use.own) freezing.add(use.batchId);
    for (const use of unserved) {
      if (!use.own) continue;
      if (use.date < nextOpenDay) {
        problems.push({ ...stale(use), code: 'shopsClosed' });
        continue;
      }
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
    const { kcal: whole } = sumsOf(batchItems(potOf(recipes, batch)!, batch.scale, ingredients), ingredients);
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
    const items = batchItems(potOf(recipes, batch)!, batch.scale, ingredients);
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
  const about = { code: 'freezerFull' as const, actual: wantedSpace, limit: freezerGrams };
  // Only what is left of an older week: another dish in this one would not change it.
  if (isOver && freezing.size === 0) problems.push({ ...about, severity: 'warning' });
  if (isOver || refused.size > 0) {
    for (const batchId of new Set([...refused, ...freezing])) {
      if (!isOver && !refused.has(batchId) && isUsualBatch(batchId)) continue;
      const batch = batchOf.get(batchId)!;
      problems.push({
        ...about,
        severity: 'error',
        date: batch.cookDate,
        batchId,
        recipeId: batch.recipeId,
      });
    }
  }
  return problems;
}
