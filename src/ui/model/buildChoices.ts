// What the person chose in "Build a week", added to what `weekInput` gathered. It
// only adds these choices: past and cooked meals are `weekInput`'s business.
import type { DateStr, Id, Keep, Meal, WeekInput, WeekPlan } from '../../domain/types.ts';
import { addDays, mealKey } from './logic.ts';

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
      .filter((m) => m.kind === 'eatenOut')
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
    if (found?.kind === 'eatenOut') return found;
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
  const keep: Keep = { batches: [...batches.values()], meals: [...rest, ...chosen] };
  return { ...input, keep, ...(freezerFull && { freezerGrams: 0 }) };
}
