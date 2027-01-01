// Portions: a closed form per person and day, and a small bounded repair for whole pieces.
// The steps are numbered as in docs/plans/WP-4.md, section 5, "solve and setPortions".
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
  WeekInput,
  WeekPlan,
} from '../domain/types.ts';
import { daysBetween } from './days.ts';
import { fitFor, withoutFrom, type Fit } from './fit.ts';
import { fixedParts, isKnown, withKept } from './fixed.ts';
import {
  DAY_TOLERANCE,
  PLATE_GRAMS,
  PORTION,
  ROUNDING,
  SERVINGS_AT_SCALE_1,
  UNASSIGNED_MAX,
  WEEK_DAYS,
  WEEK_TOLERANCE,
  plannedKcal,
} from './limits.ts';
import {
  edibleGramsPerPiece,
  getIngredient,
  isScale,
  mealKey,
  outKcal,
  rowIsLeftOut,
  wholePieces,
} from './nutrition.ts';
import { potOf, type PotRow } from './pot.ts';
import { checkPeople, checkWeek, isGuests, isSound } from './validate.ts';

export interface PortionOptions {
  /** `scale: 0` or a missing `share` is still to be chosen, everything else in here is fixed. */
  keep?: Keep;
  /** Everything before this day is fixed. */
  from?: DateStr;
  /** Meals of today that are known to be eaten, see `WeekInput`. */
  eaten?: readonly string[];
  /** Only checked, see `ValidateOptions`. */
  timeLimits?: WeekInput['timeLimits'];
  cookDays?: number;
}
export interface Portioned {
  plan: WeekPlan;
  /** Everything `validateWeek` checks except freshness, which needs the stock. */
  problems: Problem[];
}
export interface Portioner {
  solve(plan: WeekPlan, opts?: PortionOptions): Portioned;
}

const EPSILON = 1e-9;
/** Distance from the edge where a piece more or less is rounded in. */
const EDGE = ROUNDING / 10;
const REPAIR_ROUNDS = 3;
/** Scales tried per batch: nearest to the wish, and nearest to what the days lack. */
const NEAREST_SCALES = 4;
const LACKING_SCALES = 3;
const FULL_SCALES = 2;
/** A portion this part beyond its limits is a rounding matter. */
const SLACK = 0.001;
/** Second try for protein with the day this part above its target. */
const PROTEIN_EXTRA = 0.025;
/** A day is moved at most this far to balance the week, and the week until this much is left. */
const SHIFT_MAX = 0.029;
const WEEK_TRIGGER = 0.95 * WEEK_TOLERANCE;
const WEEK_AIM = 0.5 * WEEK_TOLERANCE;
/** Weight of a meal in a slot for which the person has no share. */
const EXTRA_MEAL_SHARE = 0.05;

// ---------------------------------------------------------------- recipes, prepared once

interface Amount {
  kcal: number;
  protein: number;
  weight: number;
}
/** Values at scale 1, or for one piece if the food comes in pieces. */
interface PreparedRow extends Amount {
  ingredientId: Id;
  insteadOf?: Id;
  plate?: true;
  pieces: number;
  step: number;
}
interface Prepared {
  rows: PreparedRow[];
  pieceRows: PreparedRow[];
  /** All rows without pieces, at scale 1. */
  flat: Amount;
  /** Everything at scale 1, pieces not rounded. */
  nominalKcal: number;
}

function prepare(recipe: Recipe, ingredients: ReadonlyMap<Id, Ingredient>): Prepared {
  const flat: Amount = { kcal: 0, protein: 0, weight: 0 };
  let nominalKcal = 0;
  const rows = recipe.items.map((row: PotRow): PreparedRow => {
    const ingredient = getIngredient(ingredients, row.ingredientId);
    const perPiece = edibleGramsPerPiece(ingredient);
    const grams = perPiece ?? row.grams;
    const amount: Amount = {
      kcal: (ingredient.per100g.kcal * grams) / 100,
      protein: (ingredient.per100g.protein * grams) / 100,
      weight: grams * (ingredient.cookedFactor ?? 1),
    };
    const pieces = perPiece === null ? 0 : row.grams / perPiece;
    nominalKcal += perPiece === null ? amount.kcal : amount.kcal * pieces;
    if (perPiece === null) {
      flat.kcal += amount.kcal;
      flat.protein += amount.protein;
      flat.weight += amount.weight;
    }
    return {
      ingredientId: row.ingredientId,
      ...(row.insteadOf !== undefined && { insteadOf: row.insteadOf }),
      ...(row.plate && { plate: true as const }),
      ...amount,
      pieces,
      step: perPiece === null ? 0 : ingredient.pieceStep!,
    };
  });
  return { rows, pieceRows: rows.filter((row) => row.step > 0), flat, nominalKcal };
}

/** How often a row's values count at this scale. */
const timesAt = (row: PreparedRow, scale: number, nominal: boolean): number => {
  if (row.step === 0) return scale;
  return nominal ? row.pieces * scale : wholePieces(row.pieces * scale, row.step);
};
function amountAt(recipe: Prepared, scale: number, nominal = false): Amount {
  const { flat } = recipe;
  const sum = { kcal: flat.kcal * scale, protein: flat.protein * scale, weight: flat.weight * scale };
  for (const row of recipe.pieceRows) {
    const times = timesAt(row, scale, nominal);
    sum.kcal += row.kcal * times;
    sum.protein += row.protein * times;
    sum.weight += row.weight * times;
  }
  return sum;
}
function minus(whole: Amount, leftOut: readonly PreparedRow[], scale: number, nominal: boolean): Amount {
  if (leftOut.length === 0) return whole;
  const rest = { ...whole };
  for (const row of leftOut) {
    const times = timesAt(row, scale, nominal);
    rest.kcal -= row.kcal * times;
    rest.protein -= row.protein * times;
    rest.weight -= row.weight * times;
  }
  return rest;
}

// ---------------------------------------------------------------- the state of one calculation

interface Portion {
  meal: Meal;
  day: Day;
  pot: Pot;
  leftOut: PreparedRow[];
  /** Calories this person gets, the result. */
  kcal: number;
  /** Calories this meal should have by its slot share. */
  target: number;
  min: number;
  max: number;
  /** Grams of protein per kcal. */
  density: number;
  /** Calories taken from the pot for each one eaten: above 1 for whoever goes without something. */
  factor: number;
  /** `kcal` no longer follows the day. */
  isSet: boolean;
  /** `kcal` before the pot was rounded to whole pieces. */
  wish: number;
}
interface Pot {
  batch: Batch;
  recipe: Prepared;
  portions: Portion[];
  guests: number;
  isFixed: boolean;
  /** Only for fixed ones: all calories, and those not yet given to anybody. */
  total: number;
  rest: number;
  scale: number;
  /** Part of the pot nobody gets, because of the portion limits. */
  unassigned: number;
  scales: number[];
}
interface Day {
  portions: Portion[];
  target: number;
  out: number;
  protein: number;
  /** Moves the day off its target to balance the week. */
  shift: number;
  isCounted: boolean;
}

const eaten = (day: Day): number => day.portions.reduce((sum, portion) => sum + portion.kcal, day.out);
const wanted = (portions: readonly Portion[]): number =>
  portions.reduce((sum, portion) => sum + portion.kcal * portion.factor, 0);
const daysOf = (pot: Pot): Set<Day> => new Set(pot.portions.map((portion) => portion.day));
const withoutGuests = (pot: Pot, scale: number): number => 1 - pot.guests / (SERVINGS_AT_SCALE_1 * scale);

function setBounds(pot: Pot, scale: number, nominal: boolean): Amount {
  const whole = amountAt(pot.recipe, scale, nominal);
  for (const portion of pot.portions) {
    const { slot } = portion.meal;
    const own = minus(whole, portion.leftOut, scale, nominal);
    if (own.kcal <= EPSILON) {
      Object.assign(portion, { factor: 0, density: 0, min: 0, max: 0 });
      continue;
    }
    const serving = own.kcal / (SERVINGS_AT_SCALE_1 * scale);
    portion.factor = whole.kcal / own.kcal;
    portion.density = own.protein / own.kcal;
    portion.min = PORTION[slot].min * serving;
    const plate = own.weight > 0 ? (PLATE_GRAMS[slot] * own.kcal) / own.weight : Infinity;
    portion.max = Math.max(portion.min, Math.min(PORTION[slot].max * serving, plate));
  }
  return whole;
}

/**
 * Gives every open portion `factor x wish` within its bounds, so that together they use up `total`;
 * the side with the larger violation is clipped first. Returns what could not be given.
 */
function divide(
  portions: readonly Portion[],
  total: number,
  wishOf: (portion: Portion) => number,
  costOf: (portion: Portion) => number,
): number {
  let rest = total;
  let open = [...portions];
  let wishes = open.reduce((sum, portion) => sum + wishOf(portion) * costOf(portion), 0);
  while (open.length > 0) {
    const factor = wishes > EPSILON ? rest / wishes : 0;
    let below = 0;
    let above = 0;
    for (const portion of open) {
      const kcal = factor * wishOf(portion);
      if (kcal < portion.min) below += (portion.min - kcal) * costOf(portion);
      else if (kcal > portion.max) above += (kcal - portion.max) * costOf(portion);
    }
    if (below === 0 && above === 0) {
      for (const portion of open) {
        portion.kcal = factor * wishOf(portion);
        rest -= portion.kcal * costOf(portion);
      }
      break;
    }
    const clipLow = below > above;
    open = open.filter((portion) => {
      const kcal = factor * wishOf(portion);
      if (clipLow ? kcal >= portion.min : kcal <= portion.max) return true;
      portion.kcal = clipLow ? portion.min : portion.max;
      rest -= portion.kcal * costOf(portion);
      wishes -= wishOf(portion) * costOf(portion);
      return false;
    });
  }
  return rest;
}

/** Steps 3 and 4: the open portions of a day reach its target, then its protein. */
function fillDay(day: Day): void {
  const open = day.portions.filter((portion) => !portion.isSet);
  if (open.length === 0) return;
  let budget = day.target - day.out + day.shift;
  let protein = day.protein;
  for (const portion of day.portions)
    if (portion.isSet) {
      budget -= portion.kcal;
      protein -= portion.density * portion.kcal;
    }
  const min = open.reduce((sum, portion) => sum + portion.min, 0);
  const max = open.reduce((sum, portion) => sum + portion.max, 0);
  if (budget <= min) {
    for (const portion of open) portion.kcal = portion.min;
    return;
  }
  if (budget >= max) for (const portion of open) portion.kcal = portion.max;
  else
    divide(
      open,
      budget,
      (portion) => portion.target,
      () => 1,
    );

  const has = open.reduce((sum, portion) => sum + portion.density * portion.kcal, 0);
  if (has >= protein - EPSILON) return;
  const byDensity = open.sort((a, b) => b.density - a.density);
  for (const extra of [0, PROTEIN_EXTRA * day.target]) {
    let room = Math.min(budget + extra, max) - min;
    let richest = 0;
    const kcals = byDensity.map((portion) => {
      const more = Math.min(room, portion.max - portion.min);
      room -= more;
      richest += portion.density * (portion.min + more);
      return portion.min + more;
    });
    if (richest < protein && extra === 0) continue;
    const part = richest <= has ? 1 : Math.min(1, (protein - has) / (richest - has) + EPSILON);
    byDensity.forEach((portion, at) => (portion.kcal += part * (kcals[at]! - portion.kcal)));
    return;
  }
}

/** Percentage points beyond the day's tolerance, with portions and protein in the same measure. */
function violation(day: Day): number {
  let kcal = day.out;
  let protein = 0;
  let excess = 0;
  for (const portion of day.portions) {
    kcal += portion.kcal;
    protein += portion.density * portion.kcal;
    const { pot, min, max } = portion;
    if (!pot.isFixed && pot.unassigned > UNASSIGNED_MAX) excess += pot.unassigned;
    if (!pot.isFixed)
      excess += Math.max(0, min * (1 - SLACK) - portion.kcal, portion.kcal - max * (1 + SLACK)) / day.target;
  }
  const off = Math.max(0, Math.abs(kcal - day.target) / day.target - DAY_TOLERANCE + EPSILON);
  const lack = Math.max(0, day.protein - protein - EDGE) / Math.max(1, day.protein);
  return 100 * off + 100 * excess + 2 * lack;
}
const violations = (days: Iterable<Day>): number => {
  let sum = 0;
  for (const day of days) sum += violation(day);
  return sum;
};

/**
 * Step 6: the scales at which the household gets nearest to `kcal`, nearest first. Between two
 * edges the number of pieces does not change, and guests make the equation quadratic.
 */
function scalesFor({ recipe, guests }: Pot, kcal: number): number[] {
  const guestScale = guests / SERVINGS_AT_SCALE_1;
  const middle = kcal / recipe.nominalKcal + guestScale;
  const from = Math.max(middle * 0.55, guestScale + 0.05);
  const to = Math.max(middle * 1.6, from * 1.1);
  const edges = [from, to];
  for (const { pieces, step } of recipe.pieceRows)
    for (let n = Math.floor((from * pieces) / step); ; n++) {
      const edge = ((n + 0.5) * step) / pieces;
      if (edge >= to) break;
      if (edge > from) edges.push(edge);
    }
  edges.sort((a, b) => a - b);

  const found: { off: number; scale: number }[] = [];
  for (let at = 0; at + 1 < edges.length; at++) {
    const low = edges[at]! + EDGE;
    const high = edges[at + 1]! - EDGE;
    if (high <= low) continue;
    let inPieces = 0;
    for (const row of recipe.pieceRows) inPieces += row.kcal * timesAt(row, (low + high) / 2, false);
    // (flat x s + inPieces) x (1 - guestScale / s) = kcal
    const { kcal: flat } = recipe.flat;
    let scale = (low + high) / 2;
    if (flat > EPSILON) {
      const b = inPieces - flat * guestScale - kcal;
      scale = (-b + Math.sqrt(b * b + 4 * flat * inPieces * guestScale)) / (2 * flat);
    }
    scale = Math.min(high, Math.max(low, scale));
    const gets = (flat * scale + inPieces) * (1 - guestScale / scale);
    found.push({ off: Math.abs(gets - kcal), scale });
  }
  return found.sort((a, b) => a.off - b.off).map((one) => one.scale);
}

/** Fixes a pot at a scale and divides it by the wishes. */
function setScale(pot: Pot, scale: number): void {
  pot.scale = scale;
  const whole = setBounds(pot, scale, false);
  for (const portion of pot.portions) portion.isSet = true;
  const forUs = whole.kcal * withoutGuests(pot, scale);
  const rest = divide(
    pot.portions,
    forUs,
    (portion) => portion.wish,
    (portion) => portion.factor,
  );
  // All at the smallest portion is still too much: nobody gets more than there is.
  if (rest < -EDGE) for (const portion of pot.portions) portion.kcal *= forUs / (forUs - rest);
  pot.unassigned = Math.max(0, rest / whole.kcal);
}

function setPieces(pots: readonly Pot[]): void {
  const withPieces = pots
    .filter((pot) => !pot.isFixed && pot.recipe.pieceRows.length > 0)
    .sort((a, b) => b.portions.length - a.portions.length);
  for (const pot of withPieces) {
    for (const portion of pot.portions) portion.wish = portion.kcal;
    pot.scales = scalesFor(pot, wanted(pot.portions));
    setScale(pot, pot.scales[0]!);
    for (const day of daysOf(pot)) fillDay(day);
  }
  // Step 7.
  for (let round = 0; round < REPAIR_ROUNDS; round++) {
    let isDone = true;
    for (const pot of withPieces) {
      const days = daysOf(pot);
      let least = violations(days);
      if (least <= EPSILON) continue;
      isDone = false;
      let best = pot.scale;
      const now = wanted(pot.portions);
      let lacking = 0;
      for (const day of days) lacking += day.target + day.shift - eaten(day);
      const candidates = pot.scales.slice(0, NEAREST_SCALES);
      if (Math.abs(lacking) > 1)
        candidates.push(...scalesFor(pot, Math.max(now / 2, now + lacking)).slice(0, LACKING_SCALES));
      // More than fits on the plates is never eaten, so what just fits is worth a try too.
      const most = pot.portions.reduce((sum, one) => sum + one.max * one.factor, 0);
      if (now + lacking > most) candidates.push(...scalesFor(pot, most).slice(0, FULL_SCALES));
      const attempt = (scale: number) => {
        setScale(pot, scale);
        for (const day of days) fillDay(day);
      };
      for (const scale of candidates) {
        attempt(scale);
        const found = violations(days);
        if (found >= least - EPSILON) continue;
        least = found;
        best = scale;
        if (found <= EPSILON) break;
      }
      attempt(best);
    }
    if (isDone) break;
  }
}

/** Step 8: days with open portions make up for the others. */
function balanceWeek(days: readonly Day[]): void {
  const counted = days.filter((day) => day.isCounted);
  if (counted.length === 0) return;
  const { target } = counted[0]!;
  const whole = counted.length * target;
  for (let round = 0; round < 2; round++) {
    const off = counted.map((day) => eaten(day) - target);
    const sum = off.reduce((a, b) => a + b, 0);
    if (Math.abs(sum) <= WEEK_TRIGGER * whole) return;
    let need = Math.sign(sum) * WEEK_AIM * whole - sum;
    for (const [at, day] of counted.entries()) {
      if (Math.abs(need) <= EDGE) return;
      if (day.portions.every((portion) => portion.isSet)) continue;
      const room = Math.max(0, SHIFT_MAX * target - Math.sign(need) * off[at]!);
      const move = Math.sign(need) * Math.min(room, Math.abs(need));
      if (move === 0) continue;
      const before = violation(day);
      const { shift } = day;
      const kcals = day.portions.map((portion) => portion.kcal);
      day.shift = off[at]! + move;
      fillDay(day);
      if (violation(day) > before + EPSILON) {
        day.shift = shift;
        day.portions.forEach((portion, n) => (portion.kcal = kcals[n]!));
      } else need -= eaten(day) - target - off[at]!;
    }
  }
}

// ---------------------------------------------------------------- the whole week

/**
 * For many weeks with the same people: recipes are prepared once, and once more for each set of swaps,
 * since `potOf` gives the same object for the same dish made of the same food.
 */
export function createPortioner(
  people: Person[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
): Portioner {
  const canPlan = checkPeople(people).every((problem) => problem.code !== 'badInput');
  const personById = new Map(people.map((person) => [person.id, person]));
  const prepared = new Map<Recipe, Prepared>();
  const fits = new Map<Id, Map<Recipe, Fit>>();

  const usable = new Map<Recipe, boolean>();
  const canUse = (batch: Pick<Batch, 'recipeId' | 'swaps'>): boolean => {
    const pot = potOf(recipes, batch);
    if (!pot) return false;
    let found = usable.get(pot);
    if (found === undefined) {
      found = isKnown({ recipes, ingredients }, batch) && isSound(pot, ingredients);
      usable.set(pot, found);
    }
    return found;
  };
  const preparedFor = (recipe: Recipe): Prepared => {
    let found = prepared.get(recipe);
    if (!found) prepared.set(recipe, (found = prepare(recipe, ingredients)));
    return found;
  };
  const fitOf = (recipe: Recipe, person: Person): Fit => {
    let byRecipe = fits.get(person.id);
    if (!byRecipe) fits.set(person.id, (byRecipe = new Map()));
    let found = byRecipe.get(recipe);
    if (!found) byRecipe.set(recipe, (found = fitFor(recipe, person, ingredients)));
    return found;
  };
  for (const recipe of recipes.values())
    if (!recipe.retired && canUse({ recipeId: recipe.id })) {
      preparedFor(recipe);
      for (const person of people) fitOf(recipe, person);
    }

  function solve(input: WeekPlan, opts: PortionOptions = {}): Portioned {
    const plan = withKept(input, opts.keep);
    if (canPlan) portion(plan, opts);
    return { plan, problems: checkWeek(plan, people, recipes, ingredients, opts, fitOf, canUse) };
  }

  /** Changes `plan`, which is a copy. */
  function portion(plan: WeekPlan, opts: PortionOptions): void {
    const fixed = fixedParts(opts.keep, opts.from, opts.eaten);
    const days = new Map<Id, Day[]>(
      people.map((person) => [
        person.id,
        Array.from({ length: WEEK_DAYS }, () => ({
          portions: [],
          target: plannedKcal(person),
          out: 0,
          protein: person.proteinMinG,
          shift: 0,
          isCounted: false,
        })),
      ]),
    );
    const pots = new Map<Id, Pot>();
    const unknown = new Set<Id>();
    for (const batch of plan.batches) {
      if (!isKnown({ recipes, ingredients }, batch)) unknown.add(batch.id);
      // What cannot be calculated with is left as it is; the check names it.
      if (!canUse(batch) || (batch.scale !== 0 && !isScale(batch.scale))) continue;
      const guests = plan.guests.reduce(
        (sum, guest) => sum + (guest.batchId === batch.id && isGuests(guest.servings) ? guest.servings : 0),
        0,
      );
      pots.set(batch.id, {
        batch,
        recipe: preparedFor(potOf(recipes, batch)!),
        portions: [],
        guests,
        isFixed: fixed.batch(batch) && batch.scale > 0,
        total: 0,
        rest: 0,
        scale: batch.scale,
        unassigned: 0,
        scales: [],
      });
    }

    for (const meal of plan.meals) {
      const person = personById.get(meal.personId);
      const day = days.get(meal.personId)?.[daysBetween(plan.weekStart, meal.date)];
      if (!person || !day || meal.kind === 'skipped') continue;
      if (meal.kind === 'eatenOut') {
        day.out += outKcal(meal, person);
        day.isCounted = true;
        continue;
      }
      const pot = pots.get(meal.batchId ?? '');
      if (!pot) {
        // Of an unknown dish nobody knows the calories: as with a meal out, the others keep their size.
        if (unknown.has(meal.batchId ?? '')) {
          day.out += outKcal(meal, person);
          day.isCounted = true;
        }
        continue;
      }
      // Step 1.
      if (!fixed.kept(meal)) {
        const recipe = potOf(recipes, pot.batch)!;
        const isReady = fixed.ready(pot.batch);
        const without = withoutFrom(recipe, person, ingredients, isReady, fitOf(recipe, person));
        if (without.length > 0) meal.without = [...without];
        else delete meal.without;
      }
      day.isCounted = true;
      const one: Portion = {
        meal,
        day,
        pot,
        leftOut: pot.recipe.rows.filter((row) => rowIsLeftOut(pot.recipe.rows, row, meal.without)),
        kcal: 0,
        target: 0,
        min: 0,
        max: 0,
        density: 0,
        factor: 0,
        isSet: false,
        wish: 0,
      };
      day.portions.push(one);
      pot.portions.push(one);
    }

    // Step 2.
    const allDays = [...days.values()].flat();
    for (const [personId, week] of days) {
      const { slotShares } = personById.get(personId)!;
      const shareOf = ({ meal }: Portion) => slotShares[meal.slot] || EXTRA_MEAL_SHARE;
      for (const day of week) {
        day.protein *= Math.max(0, 1 - day.out / day.target);
        const all = day.portions.reduce((sum, one) => sum + shareOf(one), 0);
        for (const one of day.portions) one.target = (Math.max(1, day.target - day.out) * shareOf(one)) / all;
      }
    }

    /** A portion that stays: fixed by the change, or given by the mark of its pot. */
    const isGiven = ({ meal, pot }: Portion) =>
      fixed.meal(meal) || !!pot.batch.marked?.includes(mealKey(meal));

    const all = [...pots.values()].filter((pot) => pot.portions.length > 0);
    for (const pot of all) {
      if (!pot.isFixed) {
        setBounds(pot, 1, true);
        continue;
      }
      const whole = setBounds(pot, pot.scale, false);
      pot.total = whole.kcal;
      pot.rest = whole.kcal * withoutGuests(pot, pot.scale);
      for (const one of pot.portions) {
        if (!isGiven(one)) continue;
        one.isSet = true;
        one.kcal = one.factor > 0 ? ((one.meal.share ?? 0) * whole.kcal) / one.factor : 0;
        pot.rest -= (one.meal.share ?? 0) * whole.kcal;
      }
      pot.rest = Math.max(0, pot.rest);
    }
    // Without calories there is nothing to calculate with: one serving each.
    const empty = all.filter((pot) => pot.recipe.nominalKcal <= EPSILON && !pot.isFixed);
    for (const pot of empty) for (const one of pot.portions) one.isSet = true;

    for (const day of allDays) fillDay(day);
    // Step 5.
    for (const pot of all) {
      if (!pot.isFixed) continue;
      const open = pot.portions.filter((one) => !one.isSet);
      const need = wanted(open);
      const part = need > pot.rest ? pot.rest / need : 1;
      for (const one of open) {
        one.kcal *= part;
        one.isSet = true;
      }
      for (const day of new Set(open.map((one) => one.day))) fillDay(day);
    }
    const free = all.filter((pot) => !empty.includes(pot));
    setPieces(free);
    for (const week of days.values()) balanceWeek(week);

    for (const pot of empty) {
      pot.batch.scale = (pot.portions.length + pot.guests) / SERVINGS_AT_SCALE_1;
      for (const one of pot.portions) one.meal.share = 1 / (SERVINGS_AT_SCALE_1 * pot.batch.scale);
    }
    for (const pot of free) {
      if (pot.isFixed) {
        for (const one of pot.portions)
          if (!isGiven(one)) one.meal.share = pot.total > 0 ? (one.kcal * one.factor) / pot.total : 0;
        continue;
      }
      if (pot.recipe.pieceRows.length === 0)
        pot.scale = wanted(pot.portions) / pot.recipe.nominalKcal + pot.guests / SERVINGS_AT_SCALE_1;
      pot.batch.scale = pot.scale;
      const { kcal } = amountAt(pot.recipe, pot.scale);
      for (const one of pot.portions) one.meal.share = (one.kcal * one.factor) / kcal;
    }
  }

  return { solve };
}

/** Chooses scales, shares and what each person goes without; never the dishes. */
export function setPortions(
  plan: WeekPlan,
  people: Person[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
  opts: PortionOptions = {},
): Portioned {
  const used = new Set(plan.batches.map((batch) => batch.recipeId));
  const needed = new Map([...recipes].filter(([id]) => used.has(id)));
  return createPortioner(people, needed, ingredients).solve(plan, opts);
}
