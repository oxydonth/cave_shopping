// Ids for new batches. Logic has no randomness of its own, so they are worked out from what the week
// is made of: the same input gives the same ids, and another dish or day another id.
import type { Id, WeekPlan } from '../../domain/types.ts';

/** FNV-1a with a final mixing, 32 bits. */
function hash(text: string, start: number): number {
  let sum = (0x811c9dc5 ^ start) >>> 0;
  for (let at = 0; at < text.length; at++) sum = Math.imul(sum ^ text.charCodeAt(at), 0x01000193);
  sum = Math.imul(sum ^ (sum >>> 16), 0x85ebca6b);
  sum = Math.imul(sum ^ (sum >>> 13), 0xc2b2ae35);
  return (sum ^ (sum >>> 16)) >>> 0;
}

/** In the form of a random UUID. */
export function idFrom(text: string): Id {
  const parts = [1, 2, 3, 4].map((start) => hash(text, Math.imul(start, 0x9e3779b1)).toString(16));
  const hex = parts.map((part) => part.padStart(8, '0')).join('');
  const variant = '89ab'[parseInt(hex[16]!, 16) % 4]!;
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20),
  ].join('-');
}

/** Gives every batch that is not in `kept` its lasting id. `taken` are ids of other plans. */
export function nameBatches(
  plan: WeekPlan,
  kept: ReadonlySet<Id>,
  taken: Iterable<Id>,
  seed: number,
): WeekPlan {
  const used = new Set([...kept, ...taken]);
  const names = new Map<Id, Id>();
  for (const { id, recipeId, cookDate } of plan.batches) {
    if (kept.has(id)) continue;
    let n = 0;
    let name: Id;
    do name = idFrom([plan.id, plan.weekStart, seed, cookDate, recipeId, n++].join('|'));
    while (used.has(name));
    used.add(name);
    names.set(id, name);
  }
  const rename = (id: Id): Id => names.get(id) ?? id;
  return {
    ...plan,
    batches: plan.batches.map((batch) => ({ ...batch, id: rename(batch.id) })),
    meals: plan.meals.map((meal) =>
      meal.batchId === undefined ? meal : { ...meal, batchId: rename(meal.batchId) },
    ),
    guests: plan.guests.map((guest) => ({ ...guest, batchId: rename(guest.batchId) })),
  };
}
