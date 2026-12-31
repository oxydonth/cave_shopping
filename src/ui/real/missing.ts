// What the store has no columns for until step L1 of docs/plans/lactose-free.md. Such a change
// is refused: storing the rest would lose it without a word.
import type { Change } from '../port.ts';

export function missingColumns(change: Change): string | null {
  if (change.kind === 'savePerson' && change.patch.lactoseFree) return 'people.milk, people.milk_fine';
  if (change.kind === 'cookBatch' && change.swaps && Object.keys(change.swaps).length > 0)
    return 'batches.swaps';
  const plan = change.kind === 'savePlan' || change.kind === 'rows' ? change.plan : undefined;
  if (plan?.batches.some((batch) => batch.swaps && Object.keys(batch.swaps).length > 0))
    return 'batches.swaps';
  const puts = change.kind === 'savePlan' || change.kind === 'rows' ? (change.puts ?? []) : [];
  if (puts.some((put) => put.table === 'household_items' && 'madeOf' in put.patch))
    return 'household_items.made_of';
  return null;
}
