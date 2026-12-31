// Portions a draft, checks all of it, and exchanges single dishes until nothing is wrong. Knows
// neither how a week is drafted nor who asks, so it serves every change of a plan.
import type { Batch, Id, Keep, Meal, Problem, WeekPlan } from '../../domain/types.ts';
import type { Portioner } from '../portions.ts';
import { checkFreshness } from '../validate.ts';
import { mainSlot, mayReplace, soFarWithout } from './choose.ts';
import type { Dish, Kitchen } from './kitchen.ts';
import { scoreDish } from './score.ts';

/** Random replacements are varied enough. */
const NO_MOODS = new Map<Id, number>();
/** Rules that no answer may break. */
const HARD: ReadonlySet<string> = new Set([
  'notFresh',
  'freezerFull',
  'repeated',
  'tooOld',
  'beforeCooking',
  'avoided',
  'excluded',
  'sharesWrong',
]);
const WEIGHT = { missingMeal: 10, hard: 8, overTime: 3, other: 1 } as const;
/** Random replacements of which the best is tried. */
const TRIED = 4;
/** Problems in a row that no free dish concerns, before giving up. */
const STUCK = 5;

export interface Checked {
  plan: WeekPlan;
  errors: Problem[];
  /** How bad the errors are together; 0 is a valid week. */
  weight: number;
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
  let solves = 0;
  /** Everything but freshness and the freezer. */
  const portion = (draft: WeekPlan, keep: Keep): Checked => {
    solves++;
    const { plan, problems } = portioner.solve(draft, { keep, timeLimits, cookDays });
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
      freezerGrams,
      keep,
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
export function repairWeek(draft: WeekPlan, options: Repair): Checked {
  const { kitchen, judge, keep, random, swaps, maxSolves } = options;
  const kept = new Set(keep.batches.map((batch) => batch.id));
  let now = judge.judge(draft, keep);
  let stuck = 0;
  for (let swap = 0; swap < swaps && now.weight > 0 && judge.solves() < maxSolves; swap++) {
    const problem = now.errors[Math.floor(random() * now.errors.length)]!;
    const batch = concerned(now.plan, problem, kept, random);
    if (!batch) {
      if (++stuck > STUCK) break;
      continue;
    }
    const dish = replacement(kitchen, now.plan, batch, random);
    if (!dish) continue;
    const batches = now.plan.batches.map((one) =>
      one === batch ? { ...one, recipeId: dish.recipe.id, scale: 0 } : one,
    );
    const next = judge.judge({ ...now.plan, batches }, keep, now.weight);
    if (next.weight <= now.weight) now = next;
  }
  return now;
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
  if (possible.length === 0) return null;
  const soFar = soFarWithout(kitchen, plan, batch, NO_MOODS);
  let best: Dish | null = null;
  let least = Infinity;
  for (let n = 0; n < TRIED; n++) {
    const dish = possible[Math.floor(random() * possible.length)]!;
    const score = scoreDish(kitchen, dish, { slot, day, eaters }, soFar, random);
    if (score < least) {
      least = score;
      best = dish;
    }
  }
  return best;
}

/** Takes out every dish that breaks a hard rule and leaves its meals open. */
export function openBroken(
  checked: Checked,
  { judge, keep, maxSolves }: Pick<Repair, 'judge' | 'keep' | 'maxSolves'>,
): Checked {
  const kept = new Set(keep.batches.map((batch) => batch.id));
  let now = checked;
  for (;;) {
    const broken = now.errors.filter(
      ({ code, batchId }) => HARD.has(code) && batchId !== undefined && !kept.has(batchId),
    );
    if (broken.length === 0) return now;
    let out = new Set(broken.filter(({ code }) => code !== 'freezerFull').map(({ batchId }) => batchId!));
    if (out.size === 0) {
      // Of the dishes that share the freezer first the one that the fewest meals need.
      const all = [...new Set(broken.map(({ batchId }) => batchId!))];
      const { plan } = now;
      all.sort((a, b) => mealsOf(plan, a).length - mealsOf(plan, b).length);
      out = new Set(judge.solves() < maxSolves ? all.slice(0, 1) : all);
    }
    now = judge.judge(withoutBatches(now.plan, out), keep);
  }
}

const withoutBatches = (plan: WeekPlan, out: ReadonlySet<Id>): WeekPlan => ({
  ...plan,
  batches: plan.batches.filter((batch) => !out.has(batch.id)),
  meals: plan.meals.filter((meal) => !out.has(meal.batchId ?? '')),
  guests: plan.guests.map((guest) => (out.has(guest.batchId) ? { ...guest, batchId: '' } : guest)),
});
