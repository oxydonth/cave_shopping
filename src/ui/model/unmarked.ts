// "Yesterday as planned?" (WP-6): the past dishes that nobody has marked.
import type { Batch, DateStr, WeekPlan } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { addDays, mealKey } from './logic.ts';
import { planAt } from './plans.ts';

/** How far back the question goes. */
const DAYS = 14;

export interface Unmarked {
  plan: WeekPlan;
  batch: Batch;
  /** Its meals of past days: skipped if the dish was not cooked. */
  past: string[];
}

export function unmarked(s: Pick<Snapshot, 'plans' | 'planInfo' | 'recipes'>, today: DateStr): Unmarked[] {
  const from = addDays(today, -DAYS);
  return s.plans
    .flatMap((plan) =>
      plan.batches
        .filter((b) => !b.cooked && b.cookDate < today && b.cookDate >= from && s.recipes.has(b.recipeId))
        .map((batch) => ({
          plan,
          batch,
          past: plan.meals
            .filter((m) => m.kind === 'batch' && m.batchId === batch.id && m.date < today)
            // Of two plans for one week only the one in use: food is taken once.
            .filter((m) => planAt(s, m.date) === plan)
            .map(mealKey),
        })),
    )
    .filter((u) => u.past.length > 0)
    .sort((a, b) => a.batch.cookDate.localeCompare(b.batch.cookDate));
}
