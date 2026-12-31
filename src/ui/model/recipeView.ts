// What the recipe, cooking and weighing pages work out from a plan. Pure; the
// amounts themselves come from `itemsForBatch`.
import type { Batch, CookLog, DateStr, Id, Meal, Pot, Recipe, Slot, WeekPlan } from '../../domain/types.ts';
import { SLOTS } from './logic.ts';

export function findBatch(plans: readonly WeekPlan[], batchId: Id): { plan: WeekPlan; batch: Batch } | null {
  for (const plan of plans) {
    const batch = plan.batches.find((b) => b.id === batchId);
    if (batch) return { plan, batch };
  }
  return null;
}

/**
 * The group of a log that only says the day. No pot has it, so it never overwrites a
 * weight that the other phone logged for the same batch.
 */
export const DAY_ONLY = '';

/** The meals that eat from the batch, in the order of the days. */
export const mealsOf = (plan: WeekPlan, batchId: Id): Meal[] =>
  plan.meals
    .filter((m) => m.kind === 'batch' && m.batchId === batchId)
    .sort((a, b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));

export interface GuestPlates {
  date: DateStr;
  slot: Slot;
  servings: number;
  share: number;
}

/** As `itemsForBatch` counts them: a guest's share is servings / (2 × scale). */
export const guestsOf = (plan: WeekPlan, batch: Batch): GuestPlates[] =>
  plan.guests
    .filter((g) => g.batchId === batch.id)
    .map(({ date, slot, servings }) => ({ date, slot, servings, share: servings / (2 * batch.scale) }))
    .sort((a, b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));

/** The day whose plates are shown: today if it eats from the batch, else its first day. */
export const servedDate = (meals: readonly { date: DateStr }[], today: DateStr): DateStr | null =>
  meals.some((m) => m.date === today) ? today : (meals[0]?.date ?? null);

/** Weighed separately, in the order of the recipe. `null`: the one pot of a dish without groups. */
export function potGroups(items: readonly { group?: string; plate?: unknown }[]): (string | null)[] {
  const cooked = items.filter((item) => !item.plate);
  const named = cooked.some((item) => item.group !== undefined);
  return [...new Set(cooked.map((item) => groupOf(item, named)))];
}

export const groupOf = (item: { group?: string }, named: boolean): string | null =>
  named ? (item.group ?? 'main') : null;

export type StepPart = string | { ingredientId: Id; factor: number };

/** A step text with its placeholders, `{id}` or `{id:0.5}`, taken apart. */
export function stepParts(step: string): StepPart[] {
  const parts: StepPart[] = [];
  let from = 0;
  for (const match of step.matchAll(/\{([a-z0-9-]+)(?::([0-9.]+))?\}/g)) {
    if (match.index > from) parts.push(step.slice(from, match.index));
    parts.push({ ingredientId: match[1]!, factor: match[2] ? Number(match[2]) : 1 });
    from = match.index + match[0].length;
  }
  if (from < step.length) parts.push(step.slice(from));
  return parts;
}

/**
 * The part of a name before its qualifiers ("Potatoes, waxy" → "Potatoes"), for use in a
 * sentence. Two foods of one dish that would share it keep their full names.
 */
export function stepNames(names: ReadonlyMap<Id, string>): Map<Id, string> {
  const short = (name: string) => name.split(/, | \(/)[0]!;
  const taken = [...names.values()].map(short);
  return new Map(
    [...names].map(([id, name]) => [
      id,
      taken.filter((other) => other === short(name)).length > 1 ? name : short(name),
    ]),
  );
}

/** Plates are shown to the nearest 5 g; stored weights are not rounded. */
export const round5 = (grams: number): number => Math.round(grams / 5) * 5;

/** The pot last used for this group, the same dish first. */
export function lastPot(
  logs: readonly CookLog[],
  group: string | null,
  pots: readonly Pot[],
  sameDish: ReadonlySet<Id>,
): Id | null {
  const used = logs
    .filter((l) => l.group === group && pots.some((p) => p.id === l.potId))
    .sort(
      (a, b) =>
        Number(sameDish.has(b.batchId)) - Number(sameDish.has(a.batchId)) ||
        b.cookedOn.localeCompare(a.cookedOn),
    );
  return used[0]?.potId ?? (pots.length === 1 ? pots[0]!.id : null);
}

/** Under 30% or over 300% of what went in is hardly the right pot. */
export const unlikelyWeight = (netGrams: number, ingredientGrams: number): boolean =>
  netGrams < 0.3 * ingredientGrams || netGrams > 3 * ingredientGrams;

/** To notice that portions changed while somebody cooks. */
export const amountsKey = (
  recipe: Recipe,
  items: readonly { ingredientId: Id; grams: number; group?: string }[],
): string =>
  [recipe.id, ...items.map((i) => `${i.ingredientId}:${i.group ?? ''}:${Math.round(i.grams * 10)}`)].join(
    '|',
  );
