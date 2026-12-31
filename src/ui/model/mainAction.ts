// The one button at the bottom of the week (WP-6, "Week"): the first rule that holds.
import type { DateStr, Id, WeekPlan } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { isKnown, SLOTS } from './logic.ts';
import { batchById } from './weekView.ts';

export type MainAction =
  | { kind: 'build' }
  | { kind: 'shop' }
  | { kind: 'cook'; batchId: Id; recipeId: Id }
  | { kind: 'portions'; batchId: Id };

/** `plan`: the one of the week shown; `undefined` if that week has none. */
export function mainAction(s: Snapshot, plan: WeekPlan | undefined, today: DateStr): MainAction | null {
  if (!plan) return { kind: 'build' };

  // Today is a shopping day, of this plan or the next, and rows are open.
  const buying = new Set(s.plans.filter((p) => p.shoppingDay === today).map((p) => p.id));
  if (s.list.some((i) => !i.checked && !i.finished && buying.has(i.weekPlanId ?? '')))
    return { kind: 'shop' };

  const eatenToday = plan.meals
    .filter((m) => m.date === today && m.kind === 'batch')
    .sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot))
    .flatMap((m) => batchById(plan, m.batchId) ?? []);

  const longest = plan.batches
    .filter((b) => b.cookDate === today && !b.cooked && isKnown(s, b.recipeId))
    .filter((b) => eatenToday.some((e) => e.id === b.id))
    .sort((a, b) => s.recipes.get(b.recipeId)!.minutes.total - s.recipes.get(a.recipeId)!.minutes.total)[0];
  if (longest) return { kind: 'cook', batchId: longest.id, recipeId: longest.recipeId };

  const cooked = eatenToday.filter((b) => b.cooked && isKnown(s, b.recipeId));
  // The dish eaten last in the day is the one that is still to be served.
  return cooked.length ? { kind: 'portions', batchId: cooked.at(-1)!.id } : null;
}
