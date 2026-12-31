// Builds a week: drafts it, exchanges what does not work, and starts again a limited number of times.
// The parts are in week/: what every dish can do (kitchen), what is liked (score), the choice (choose),
// the first version (draft), the exchange (repair) and the proof that no week exists (prove).
import { rng } from '../domain/random.ts';
import type { Problem, WeekInput, WeekPlan } from '../domain/types.ts';
import { createPortioner } from './portions.ts';
import { checkOptions, checkPeople, validateWeek } from './validate.ts';
import { draftWeek, type Draft } from './week/draft.ts';
import { fitPacks } from './week/fit-packs.ts';
import { nameBatches } from './week/ids.ts';
import { openKitchen } from './week/kitchen.ts';
import { proveImpossible } from './week/prove.ts';
import { createJudge, openBroken, repairWeek, type Checked } from './week/repair.ts';

export type BuildResult =
  | { plan: WeekPlan }
  | {
      /** Why no week was found; exact limits if `proven`. */
      impossible: Problem[];
      /** False: the search ran out of attempts, and another seed may succeed. */
      proven: boolean;
      /** Always usable. */
      closest: WeekPlan;
      /** Those of `closest`, every relaxation included. */
      problems: Problem[];
    };

/** Limits in place of a clock, so that every device finds the same week. */
const MAX_STARTS = 20;
export const MAX_SOLVES = 250;
const SWAPS = 30;
/** After so many starts without a week, look whether one can exist at all. */
const STARTS_BEFORE_PROOF = 4;
/** Swaps for the closest week, and solves for taking out what still breaks a rule. */
const LAST_SWAPS = 24;
const LAST_SOLVES = 6;
const FOR_SEARCH = MAX_SOLVES - LAST_SWAPS - LAST_SOLVES;

export function buildWeek(input: WeekInput): BuildResult {
  return search(input).result;
}

/** With the number of solves, for tests. */
export function search(input: WeekInput): { result: BuildResult; solves: number } {
  const unusable = [...checkPeople(input.people), ...checkOptions(input)].filter(
    (problem) => problem.code === 'badInput',
  );
  if (unusable.length > 0) return { result: refuse(input, unusable), solves: 0 };

  const kitchen = openKitchen(input);
  const judge = createJudge(kitchen, createPortioner(input.people, input.recipes, input.ingredients));
  const random = rng(input.seed);
  let best: { checked: Checked; draft: Draft } | null = null;
  let proof: Problem[] = [];

  for (let start = 0; start < MAX_STARTS && judge.solves() < FOR_SEARCH; start++) {
    if (start === STARTS_BEFORE_PROOF) {
      proof = proveImpossible(kitchen);
      if (proof.length > 0) break;
    }
    const draft = draftWeek(kitchen, random, start);
    const checked = repairWeek(draft.plan, {
      kitchen,
      judge,
      keep: draft.keep,
      random,
      swaps: draft.hasFlaw ? 0 : SWAPS,
      maxSolves: FOR_SEARCH,
    });
    if (checked.weight === 0) {
      for (const { plan: week } of [fitPacks(kitchen, judge, checked, draft.keep), checked]) {
        const { plan, problems } = finish(input, week);
        if (isValid(problems)) return { result: { plan }, solves: judge.solves() };
      }
    }
    if (!best || checked.weight < best.checked.weight) best = { checked, draft };
  }

  const { checked, draft } = best!;
  const last = { kitchen, judge, keep: draft.keep, random, swaps: LAST_SWAPS };
  const closest = openBroken(repairWeek(checked.plan, { ...last, maxSolves: FOR_SEARCH + LAST_SWAPS }), {
    ...last,
    maxSolves: MAX_SOLVES - 1,
  });
  const { plan, problems } = finish(input, closest.plan);
  const solves = judge.solves();
  if (isValid(problems)) return { result: { plan }, solves };
  const isProven = proof.length > 0;
  const impossible = isProven ? proof : reasons(problems);
  return { result: { impossible, proven: isProven, closest: plan, problems }, solves };
}

const isValid = (problems: readonly Problem[]): boolean =>
  problems.every((problem) => problem.severity !== 'error');

/** Lasting ids, and the check that everybody else makes too. */
function finish(input: WeekInput, draft: WeekPlan): { plan: WeekPlan; problems: Problem[] } {
  const { people, recipes, ingredients, keep, open, seed } = input;
  const taken = open.flatMap((other) => other.batches.map((batch) => batch.id));
  const plan = nameBatches(draft, new Set(keep.batches.map((batch) => batch.id)), taken, seed);
  return { plan, problems: validateWeek(plan, people, recipes, ingredients, input) };
}

/** What stood in the way, each reason once per person and slot. */
function reasons(problems: readonly Problem[]): Problem[] {
  const found = new Map<string, Problem>();
  for (const problem of problems) {
    if (problem.severity !== 'error') continue;
    const { code, slot, date } = problem;
    const reason: Problem =
      code === 'missingMeal'
        ? { code: 'tooFewDishes', severity: 'error', slot: slot!, date: date! }
        : problem;
    const key = [reason.code, reason.personId, reason.slot].join('|');
    if (!found.has(key)) found.set(key, reason);
  }
  return [...found.values()];
}

/** Targets or settings nobody can plan with. */
function refuse(input: WeekInput, impossible: Problem[]): BuildResult {
  const { id, weekStart, shoppingDay, keep } = input;
  const closest: WeekPlan = {
    id,
    weekStart,
    shoppingDay,
    batches: keep.batches.filter((batch) => batch.scale > 0),
    meals: keep.meals,
    guests: [],
  };
  const problems = validateWeek(closest, input.people, input.recipes, input.ingredients, input);
  return { impossible, proven: true, closest, problems };
}
