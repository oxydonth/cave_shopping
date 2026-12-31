// What the person chose in "Build a week", added to what `weekInput` gathered. It
// only adds these choices: past and cooked meals are `weekInput`'s business.
import type { Batch, DateStr, Id, Keep, Meal, WeekInput, WeekPlan } from '../../domain/types.ts';
import { addDays, isByPlanner, mealKey } from './logic.ts';
import { potId } from './potId.ts';
import { usualDish, USUAL_SLOTS } from './usual.ts';

export interface BuildChoices {
  /** Meal keys that are eaten out. */
  out: ReadonlySet<string>;
  /** Batches of `plan` whose dish stays. */
  stay: ReadonlySet<Id>;
  freezerFull: boolean;
}

/** Meals out of the week before, and those the plan of this week already has. */
export function mealsOut(before: WeekPlan | undefined, plan: WeekPlan | null, today: DateStr): Set<string> {
  const out = (p: WeekPlan | null | undefined, days: number) =>
    (p?.meals ?? [])
      // What the planner set because the shops were closed, nobody chose.
      .filter((m) => m.kind === 'eatenOut' && !isByPlanner(m))
      .map((m) => ({ ...m, date: addDays(m.date, days) }))
      .filter((m) => m.date >= today)
      .map(mealKey);
  // Once the week has a plan, its own meals out are what counts.
  return new Set(plan ? out(plan, 0) : out(before, 7));
}

export function withChoices(
  input: WeekInput,
  plan: WeekPlan | null,
  today: DateStr,
  { out, stay, freezerFull }: BuildChoices,
): WeekInput {
  const old = new Map(plan?.meals.map((m) => [mealKey(m), m]));
  const eaten = [...out].map((key): Meal => {
    const found = old.get(key);
    // Ticked by a person: from now on their choice.
    if (found?.kind === 'eatenOut' && !isByPlanner(found)) return found;
    const [personId, date, slot] = key.split('|') as [Id, DateStr, Meal['slot']];
    return { personId, date, slot, kind: 'eatenOut' };
  });
  const stayed =
    plan?.meals.filter(
      (m) => m.kind === 'batch' && m.date >= today && stay.has(m.batchId ?? '') && !out.has(mealKey(m)),
    ) ?? [];
  const chosen = [...stayed, ...eaten];
  const keys = new Set(chosen.map(mealKey));
  // A meal out that was unticked is planned again.
  const rest = input.keep.meals.filter(
    (m) => !keys.has(mealKey(m)) && !(m.date >= today && m.kind === 'eatenOut'),
  );
  const batches = new Map(input.keep.batches.map((b) => [b.id, b]));
  for (const batch of plan?.batches ?? []) if (stay.has(batch.id)) batches.set(batch.id, batch);
  const fixed: Keep = { batches: [...batches.values()], meals: [...rest, ...chosen] };
  const usual = usualKeep(input, today, fixed);
  const keep: Keep = {
    batches: [...fixed.batches, ...usual.batches],
    meals: [...fixed.meals, ...usual.meals],
  };
  return { ...input, keep, ...(freezerFull && { freezerGrams: 0 }) };
}

/**
 * What is eaten every day, for each open day: one batch a day, shared if both have
 * the same dish, with a fixed amount. A chosen dish, a meal out or guests win. Days
 * on which the shops are closed are left to the builder, which takes it only from home.
 */
export function usualKeep(input: WeekInput, today: DateStr, fixed: Keep): Keep {
  const taken = new Set(fixed.meals.map(mealKey));
  const out: Keep = { batches: [], meals: [] };
  for (let n = 0; n < 7; n++) {
    const date = addDays(input.weekStart, n);
    if (date < today || date < (input.nextOpenDay ?? today)) continue;
    for (const slot of USUAL_SLOTS) {
      if (input.guests.some((g) => g.date === date && g.slot === slot)) continue;
      const wanted = input.people.flatMap((person) => {
        const usual = person.usual[slot];
        const found = usual && usualDish(input.recipes, input.ingredients, person, usual.recipeId);
        if (!usual || !found?.fits || taken.has(mealKey({ personId: person.id, date, slot }))) return [];
        return [{ personId: person.id, servings: usual.servings, ...found }];
      });
      for (const recipeId of new Set(wanted.map((w) => w.recipe.id))) {
        const eaters = wanted.filter((w) => w.recipe.id === recipeId);
        const servings = eaters.reduce((sum, w) => sum + w.servings, 0);
        if (!(servings > 0)) continue;
        const batch: Batch = {
          id: potId(input.id, 'usual', date, slot, recipeId),
          recipeId,
          scale: servings / 2,
          cookDate: date,
        };
        out.batches.push(batch);
        for (const w of eaters) {
          out.meals.push({
            personId: w.personId,
            date,
            slot,
            kind: 'batch',
            batchId: batch.id,
            share: w.servings / servings,
            ...(w.without.length && { without: w.without }),
          });
        }
      }
    }
  }
  return out;
}
