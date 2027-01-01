// Portions a draft, checks all of it, and exchanges single dishes until nothing is wrong. Knows
// neither how a week is drafted nor who asks, so it serves every change of a plan.
import type { Batch, Id, Keep, Meal, Problem, WeekPlan } from '../../domain/types.ts';
import { fixedParts } from '../fixed.ts';
import { PORTION, SERVINGS_AT_SCALE_1 } from '../limits.ts';
import { mealKey } from '../nutrition.ts';
import type { Portioner } from '../portions.ts';
import { withSwaps } from '../swaps.ts';
import { checkFreshness } from '../validate.ts';
import { mainSlot, mayReplace, soFarWithout } from './choose.ts';
import type { Dish, Kitchen } from './kitchen.ts';
import { scoreDish, type Place } from './score.ts';

/** Random replacements are varied enough. */
const NO_MOODS = new Map<Id, number>();
/** Rules that no answer may break. */
const HARD: ReadonlySet<string> = new Set([
  'notFresh',
  'shopsClosed',
  'freezerFull',
  'repeated',
  'tooOld',
  'beforeCooking',
  'avoided',
  'excluded',
  'lactose',
  'sharesWrong',
]);
const WEIGHT = { missingMeal: 10, hard: 8, overTime: 3, other: 1 } as const;
/** Random replacements of which the best is tried. */
const TRIED = 4;
/** Problems in a row that no free dish concerns, before giving up. */
const STUCK = 5;
/** Part of the freezer that a pinned dish made smaller may fill. */
const JUST_FITS = 0.98;

export interface Checked {
  plan: WeekPlan;
  errors: Problem[];
  /** How bad the errors are together; 0 is a valid week. */
  weight: number;
}
/** With what is fixed by now: a pinned dish may have been given an amount. */
export interface Repaired extends Checked {
  keep: Keep;
}
export type Judge = ReturnType<typeof createJudge>;

const weigh = (errors: readonly Problem[]): number =>
  errors.reduce((sum, { code }) => {
    if (code === 'missingMeal') return sum + WEIGHT.missingMeal;
    if (HARD.has(code)) return sum + WEIGHT.hard;
    return sum + (code === 'overTime' ? WEIGHT.overTime : WEIGHT.other);
  }, 0);

/** Portions and checks weeks, and counts how often. */
export function createJudge(kitchen: Kitchen, portioner: Portioner) {
  const { people, recipes, ingredients, open, stock, today, freezerGrams, timeLimits, cookDays } =
    kitchen.input;
  const { nextOpenDay } = kitchen.input;
  let solves = 0;
  /** Everything but freshness and the freezer. */
  const portion = (draft: WeekPlan, keep: Keep): Checked => {
    solves++;
    // Who eats from a pot decides which products it gets.
    const made = withSwaps(draft, people, recipes, ingredients, kitchen.isMade);
    const { plan, problems } = portioner.solve(made, {
      keep,
      from: kitchen.from,
      eaten: kitchen.input.eaten,
      timeLimits,
      cookDays,
    });
    const errors = problems.filter((problem) => problem.severity === 'error');
    return { plan, errors, weight: weigh(errors) };
  };
  /** Weeks that are worse than `atMost` are not looked at any further. */
  const judge = (draft: WeekPlan, keep: Keep, atMost = Infinity): Checked => {
    const portioned = portion(draft, keep);
    if (portioned.weight > atMost) return portioned;
    const { plan } = portioned;
    const freshness = checkFreshness(plan, people, recipes, ingredients, {
      open,
      stock,
      today,
      nextOpenDay,
      freezerGrams,
      keep,
      from: kitchen.from,
    });
    const errors = [...portioned.errors, ...freshness.filter((problem) => problem.severity === 'error')];
    return { plan, errors, weight: weigh(errors) };
  };
  return { portion, judge, solves: () => solves };
}

const mealsOf = (plan: WeekPlan, batchId: Id): Meal[] =>
  plan.meals.filter((meal) => meal.kind === 'batch' && meal.batchId === batchId);

interface Repair {
  kitchen: Kitchen;
  judge: Judge;
  keep: Keep;
  random: () => number;
  swaps: number;
  /** Never more than this many solves in all. */
  maxSolves: number;
}

/** Exchanges dishes that are not in `keep`, as long as that makes nothing worse. */
export function repairWeek(draft: WeekPlan, options: Repair): Repaired {
  const { kitchen, judge, random, swaps, maxSolves } = options;
  let { keep } = options;
  const kept = new Set(keep.batches.map((batch) => batch.id));
  let now = judge.judge(draft, keep);
  let stuck = 0;
  for (let swap = 0; swap < swaps && now.weight > 0 && judge.solves() < maxSolves; swap++) {
    const problem = now.errors[Math.floor(random() * now.errors.length)]!;
    const batch = concerned(now.plan, problem, kept, random);
    if (!batch) {
      const smaller =
        problem.code === 'freezerFull' ? withSmallerPot(kitchen, now.plan, problem, keep, random) : null;
      if (!smaller) {
        if (++stuck > STUCK) break;
        continue;
      }
      const next = judge.judge(smaller.plan, smaller.keep, now.weight);
      if (next.weight <= now.weight) {
        now = next;
        ({ keep } = smaller);
      }
      continue;
    }
    const dish = replacement(kitchen, now.plan, batch, random);
    if (!dish) continue;
    const batches = now.plan.batches.map((one) =>
      one === batch ? { id: one.id, recipeId: dish.recipe.id, scale: 0, cookDate: one.cookDate } : one,
    );
    const next = judge.judge({ ...now.plan, batches }, keep, now.weight);
    if (next.weight <= now.weight) now = next;
  }
  return { ...now, keep };
}

/**
 * The household chose this dish, but not how much of it: what is eaten of it later gets a dish of its
 * own, lunches first, since they need no further cooking day. If that is not enough, all eat a little less.
 */
function withSmallerPot(
  kitchen: Kitchen,
  plan: WeekPlan,
  { batchId, actual = 0, limit = 0 }: Problem,
  keep: Keep,
  random: () => number,
): { plan: WeekPlan; keep: Keep } | null {
  const { people } = kitchen.input;
  const pot = plan.batches.find((batch) => batch.id === batchId);
  // By the household; an amount chosen here may shrink again.
  const fixed = fixedParts(kitchen.input.keep, kitchen.from);
  if (!pot || !kitchen.isKeptBatch(pot) || fixed.batch(pot)) return null;
  const all = mealsOf(plan, pot.id);
  const [later] = all
    .filter((meal) => !fixed.kept(meal) && meal.date > pot.cookDate)
    .sort(
      (a, b) => Number(a.slot === 'dinner') - Number(b.slot === 'dinner') || b.date.localeCompare(a.date),
    );
  if (later) {
    const { date, slot } = later;
    const moved = all.filter((meal) => meal.date === date && meal.slot === slot && !fixed.kept(meal));
    const day = kitchen.dayOf(date);
    const eaters = people.flatMap((person, at) =>
      moved.some((meal) => meal.personId === person.id) ? [at] : [],
    );
    const own: Batch = { id: `extra-${plan.batches.length}`, recipeId: '', scale: 0, cookDate: date };
    const meals = plan.meals.map((meal) => (moved.includes(meal) ? { ...meal, batchId: own.id } : meal));
    const possible = kitchen
      .choices(slot, eaters, day)
      .filter((dish) => mayReplace(kitchen, plan.batches, plan.meals, own, dish, moved));
    const dish = bestOfFew(kitchen, plan, own, possible, { slot, day, eaters }, random);
    if (dish) {
      const batches = [...plan.batches, { ...own, recipeId: dish.recipe.id }];
      const guests = plan.guests.map((guest) =>
        guest.date === date && guest.slot === slot && guest.batchId === pot.id
          ? { ...guest, batchId: own.id }
          : guest,
      );
      return { plan: { ...plan, batches, meals, guests }, keep };
    }
  }
  const scale = pot.scale * Math.min(1, (JUST_FITS * limit) / actual);
  let least = 0;
  for (const meal of all) least += PORTION[meal.slot].min;
  for (const guest of plan.guests) if (guest.batchId === pot.id) least += guest.servings;
  if (scale * SERVINGS_AT_SCALE_1 < least) return null;
  const batches = keep.batches.map((batch) => (batch.id === pot.id ? { ...batch, scale } : batch));
  return { plan, keep: { ...keep, batches } };
}

/** A free dish that has to do with the problem. */
function concerned(
  plan: WeekPlan,
  problem: Problem,
  kept: ReadonlySet<Id>,
  random: () => number,
): Batch | null {
  const isMeant = (meal: Meal) => {
    if (problem.personId !== undefined && problem.date !== undefined && problem.batchId === undefined)
      return meal.personId === problem.personId && meal.date === problem.date;
    if (problem.batchId !== undefined) return meal.batchId === problem.batchId;
    return problem.personId === undefined || meal.personId === problem.personId;
  };
  const meals = plan.meals.filter(
    (meal) => meal.kind === 'batch' && !kept.has(meal.batchId!) && isMeant(meal),
  );
  const meal = meals[Math.floor(random() * meals.length)];
  return plan.batches.find((batch) => batch.id === meal?.batchId) ?? null;
}

/** The best of a few random dishes that may take the place of this one. */
function replacement(kitchen: Kitchen, plan: WeekPlan, batch: Batch, random: () => number): Dish | null {
  const own = mealsOf(plan, batch.id);
  const slot = mainSlot(own, batch);
  const day = kitchen.dayOf(batch.cookDate);
  const eaters = kitchen.input.people.flatMap((person, at) =>
    own.some((meal) => meal.personId === person.id) ? [at] : [],
  );
  const now = kitchen.dishOfBatch(batch)?.id;
  const possible = kitchen
    .choices(slot, eaters, day)
    .filter((dish) => dish.id !== now && mayReplace(kitchen, plan.batches, plan.meals, batch, dish, own));
  return bestOfFew(kitchen, plan, batch, possible, { slot, day, eaters }, random);
}

function bestOfFew(
  kitchen: Kitchen,
  plan: WeekPlan,
  batch: Batch,
  possible: readonly Dish[],
  place: Place,
  random: () => number,
): Dish | null {
  if (possible.length === 0) return null;
  const soFar = soFarWithout(kitchen, plan, batch, NO_MOODS);
  let best: Dish | null = null;
  let least = Infinity;
  for (let n = 0; n < TRIED; n++) {
    const dish = possible[Math.floor(random() * possible.length)]!;
    const score = scoreDish(kitchen, dish, place, soFar, random);
    if (score < least) {
      least = score;
      best = dish;
    }
  }
  return best;
}

export interface Opened extends Checked {
  /** By `mealKey`: meals left open because their dish was too much for the freezer. */
  forFreezer: ReadonlyMap<string, Problem>;
}

/** Takes out every dish that breaks a hard rule and leaves its meals open. */
export function openBroken(
  checked: Checked,
  { judge, keep, maxSolves }: Pick<Repair, 'judge' | 'keep' | 'maxSolves'>,
): Opened {
  const kept = new Set(keep.batches.map((batch) => batch.id));
  const forFreezer = new Map<string, Problem>();
  let now = checked;
  for (;;) {
    const broken = now.errors.filter(
      ({ code, batchId }) => HARD.has(code) && batchId !== undefined && !kept.has(batchId),
    );
    if (broken.length === 0) return { ...now, forFreezer };
    let out = new Set(broken.filter(({ code }) => code !== 'freezerFull').map(({ batchId }) => batchId!));
    if (out.size === 0) {
      // Of the dishes that share the freezer first the one that the fewest meals need.
      const all = [...new Set(broken.map(({ batchId }) => batchId!))];
      const { plan } = now;
      all.sort((a, b) => mealsOf(plan, a).length - mealsOf(plan, b).length);
      out = new Set(judge.solves() < maxSolves ? all.slice(0, 1) : all);
    }
    for (const problem of broken)
      if (problem.code === 'freezerFull' && out.has(problem.batchId!))
        for (const meal of mealsOf(now.plan, problem.batchId!)) forFreezer.set(mealKey(meal), problem);
    now = judge.judge(withoutBatches(now.plan, out), keep);
  }
}

const withoutBatches = (plan: WeekPlan, out: ReadonlySet<Id>): WeekPlan => ({
  ...plan,
  batches: plan.batches.filter((batch) => !out.has(batch.id)),
  meals: plan.meals.filter((meal) => !out.has(meal.batchId ?? '')),
  guests: plan.guests.map((guest) => (out.has(guest.batchId) ? { ...guest, batchId: '' } : guest)),
});
