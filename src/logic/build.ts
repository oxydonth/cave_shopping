// Builds a week: drafts it, exchanges what does not work, and starts again a limited number of times.
// The parts are in week/: what every dish can do (kitchen), what is liked (score), the choice (choose),
// the first version (draft), the exchange (repair) and the proof that no week exists (prove).
import { rng } from '../domain/random.ts';
import type { Id, Problem, WeekInput, WeekPlan } from '../domain/types.ts';
import { mealKey } from './nutrition.ts';
import { createPortioner } from './portions.ts';
import { checkOptions, checkPeople, isGuests, validateWeek } from './validate.ts';
import { planWhileClosed } from './week/closed.ts';
import { draftWeek } from './week/draft.ts';
import { fitPacks } from './week/fit-packs.ts';
import { nameBatches } from './week/ids.ts';
import { openKitchen, type Kitchen } from './week/kitchen.ts';
import { proveImpossible } from './week/prove.ts';
import { createJudge, openBroken, repairWeek, type Opened, type Repaired } from './week/repair.ts';
import { withTastes } from './week/tastes.ts';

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
/** So many more starts if a week is valid, but leftovers of a fixed amount make a day short. */
const STARTS_FOR_CLEAN = 10;
/** Then leftovers must be enough for all that a meal should bring. */
const WHOLE_MEAL = 1;
/** Swaps for the closest week, and solves for taking out what still breaks a rule. */
const LAST_SWAPS = 24;
const LAST_SOLVES = 6;
const FOR_SEARCH = MAX_SOLVES - LAST_SWAPS - LAST_SOLVES;

export function buildWeek(input: WeekInput): BuildResult {
  return planWhileClosed(input, (given) => search(given).result);
}

/** With the number of solves, for tests. */
export function search(given: WeekInput): { result: BuildResult; solves: number } {
  const { input, replaced } = withTastes(given);
  const guests = input.guests
    .filter((guest) => !isGuests(guest.servings))
    .map(({ date, slot, servings }): Problem => ({
      code: 'badInput',
      severity: 'error',
      date,
      slot,
      actual: servings,
    }));
  const unusable = [...checkPeople(input.people), ...checkOptions(input), ...guests].filter(
    (problem) => problem.code === 'badInput',
  );
  if (unusable.length > 0) return { result: refuse(input, unusable), solves: 0 };

  const kitchen = openKitchen(input);
  const judge = createJudge(kitchen, createPortioner(input.people, input.recipes, input.ingredients));
  const random = rng(input.seed);
  let best: Repaired | null = null;
  let valid: { plan: WeekPlan; blemishes: number } | null = null;
  let lastStart = MAX_STARTS;
  let proof: Problem[] = [];

  for (let start = 0; start < lastStart && judge.solves() < FOR_SEARCH; start++) {
    if (start === STARTS_BEFORE_PROOF && !valid) {
      proof = proveImpossible(kitchen);
      if (proof.length > 0) break;
    }
    const draft = draftWeek(kitchen, random, start, valid ? WHOLE_MEAL : undefined);
    const checked = repairWeek(draft.plan, {
      kitchen,
      judge,
      keep: draft.keep,
      random,
      swaps: draft.hasFlaw ? 0 : SWAPS,
      maxSolves: FOR_SEARCH,
    });
    if (checked.weight === 0) {
      for (const { plan: week } of [fitPacks(kitchen, judge, checked, checked.keep), checked]) {
        const { plan, problems } = finish(input, week, kitchen.from, replaced);
        if (!isValid(problems)) continue;
        const blemishes = countBlemishes(problems, kitchen);
        if (blemishes === 0) return { result: { plan }, solves: judge.solves() };
        lastStart = Math.min(lastStart, start + 1 + STARTS_FOR_CLEAN);
        if (!valid || blemishes < valid.blemishes) valid = { plan, blemishes };
        break;
      }
    }
    if (!best || checked.weight < best.weight) best = checked;
  }
  if (valid) return { result: { plan: valid.plan }, solves: judge.solves() };

  const last = repairWeek(best!.plan, {
    kitchen,
    judge,
    keep: best!.keep,
    random,
    swaps: LAST_SWAPS,
    maxSolves: FOR_SEARCH + LAST_SWAPS,
  });
  const closest = openBroken(last, { judge, keep: last.keep, maxSolves: MAX_SOLVES - 1 });
  const { plan, problems } = finish(input, closest.plan, kitchen.from, replaced);
  const solves = judge.solves();
  if (isValid(problems)) return { result: { plan }, solves };
  const isProven = proof.length > 0;
  const impossible = isProven ? proof : reasons(problems, kitchen, closest);
  return { result: { impossible, proven: isProven, closest: plan, problems }, solves };
}

const isValid = (problems: readonly Problem[]): boolean =>
  problems.every((problem) => problem.severity !== 'error');

const BLEMISHES: ReadonlySet<string> = new Set([
  'dayUnder',
  'dayOver',
  'proteinLow',
  'portionSmall',
  'portionLarge',
]);
/** Days still to come that miss their target, though nobody is to blame. */
const countBlemishes = (problems: readonly Problem[], kitchen: Kitchen): number =>
  problems.filter(({ code, date, slot, personId }) => {
    if (!BLEMISHES.has(code) || date === undefined || date < kitchen.from) return false;
    // The size of a usual meal is the person's own choice.
    const person = kitchen.input.people.findIndex((one) => one.id === personId);
    return !slot || !kitchen.usualAt(person, kitchen.dayOf(date), slot);
  }).length;

/** Lasting ids, and the check that everybody else makes too; before `from` all has been eaten. */
function finish(
  input: WeekInput,
  draft: WeekPlan,
  from: string,
  replaced: readonly Id[],
): { plan: WeekPlan; problems: Problem[] } {
  const { people, recipes, ingredients, keep, open, seed } = input;
  const taken = [...replaced, ...open.flatMap((other) => other.batches.map((batch) => batch.id))];
  const plan = nameBatches(draft, new Set(keep.batches.map((batch) => batch.id)), taken, seed);
  return { plan, problems: validateWeek(plan, people, recipes, ingredients, { ...input, from }) };
}

/** Drafts that show what a larger freezer would change. */
const DRAFTS_WITH_ROOM = 2;

/** What stood in the way, each reason once per person and slot. */
function reasons(problems: readonly Problem[], kitchen: Kitchen, { forFreezer }: Opened): Problem[] {
  const found = new Map<string, Problem>();
  let filled: ReadonlySet<string> | undefined;
  for (const problem of problems) {
    if (problem.severity !== 'error') continue;
    const reason = problem.code === 'missingMeal' ? whyOpen(problem) : problem;
    const key = [reason.code, reason.personId, reason.slot].join('|');
    if (!found.has(key)) found.set(key, reason);
  }
  return [...found.values()];

  /** Meals that find a dish as soon as the freezer has room for everything. */
  function withRoom(): ReadonlySet<string> {
    const roomy = openKitchen({ ...kitchen.input, freezerGrams: Infinity });
    const random = rng(kitchen.input.seed);
    const drafts = Array.from({ length: DRAFTS_WITH_ROOM }, (_, start) => draftWeek(roomy, random, start));
    return new Set(drafts.flatMap(({ plan }) => plan.meals.map(mealKey)));
  }
  /** A meal stays open because the freezer is too small, or because too few dishes suit. */
  function whyOpen({ personId = '', slot = 'dinner', date = '' }: Problem): Problem {
    const about = { severity: 'error' as const, slot, date };
    const full = forFreezer.get(mealKey({ personId, slot, date }));
    const person = kitchen.input.people.findIndex((one) => one.id === personId);
    const isForFreezer =
      full !== undefined ||
      (kitchen.lacksFreezer(person, kitchen.dayOf(date), slot) &&
        (filled ??= withRoom()).has(mealKey({ personId, slot, date })));
    if (!isForFreezer) return { code: 'tooFewDishes', ...about };
    const { freezerGrams: limit } = kitchen.input;
    return { code: 'freezerFull', ...about, limit, ...(full && { actual: full.actual! }) };
  }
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
  const problems = validateWeek(closest, input.people, input.recipes, input.ingredients, {
    ...input,
    from: input.today,
  });
  return { impossible, proven: true, closest, problems };
}
