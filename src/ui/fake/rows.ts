// The invented data as rows of WP5's tables.
import type { Id, ListItem, Person, StockItem, WeekPlan } from '../../domain/types.ts';
import { rowId, type SampleRow } from '../../sync/index.ts';
import { toWrites } from '../model/inventory.ts';
import { people, pots, profiles, shops } from './data.ts';

/** `targets: false`: the two people exist, nothing is set up. */
export function peopleRows(
  targets = true,
  lactoseFree: Record<Id, NonNullable<Person['lactoseFree']>> = {},
): SampleRow[] {
  return people.flatMap((p, n): SampleRow[] => {
    const { displayName, language, rulesAnswered } = profiles[n]!;
    const { dailyKcal, proteinMinG, bufferKcal, slotShares } = p;
    const free = lactoseFree[p.id];
    // "No milk at all" and lactose-free are the answer about milk, no rows of their own.
    const milk = p.excludedLabels.includes('lactose')
      ? { milk: 'none' as const }
      : free && { milk: 'lactoseFree' as const, milkFine: free.fine };
    const set = targets ? { dailyKcal, proteinMinG, bufferKcal, slotShares, rulesAnswered, ...milk } : {};
    return [
      { table: 'people', id: p.id, patch: { position: n + 1, displayName, language, ...set } },
      ...(targets ? p.avoids : []).map((a): SampleRow => ({
        table: 'avoids',
        patch:
          'family' in a.what
            ? { personId: p.id, kind: 'family', ref: a.what.family, when: a.when }
            : { personId: p.id, kind: 'ingredient', ref: a.what.ingredientId, when: a.when },
      })),
      ...(targets ? p.excludedLabels : [])
        .filter((ref) => ref !== 'lactose')
        .map((ref): SampleRow => ({
          table: 'exclusions',
          patch: { personId: p.id, kind: 'label', ref },
        })),
    ];
  });
}

export const householdRows = (): SampleRow[] => [
  ...shops.map((s): SampleRow => ({
    table: 'chains',
    patch: { slug: s.chain, name: s.name, enabled: s.isOn, hasCard: s.hasCard, hasApp: s.hasApp },
  })),
  ...pots.map((p): SampleRow => ({ table: 'pots', id: p.id, patch: { name: p.name, emptyG: p.emptyGrams } })),
];

export function planRows(plan: WeekPlan, chains: string[] = []): SampleRow[] {
  const { id: planId, weekStart, shoppingDay } = plan;
  return [
    { table: 'week_plans', id: planId, patch: { weekStart, shoppingDay, chosen: true, chains } },
    ...plan.batches.map(({ id, cooked, ...batch }): SampleRow => ({
      table: 'batches',
      id,
      patch: { planId, ...batch, cookedOn: cooked ? batch.cookDate : null },
    })),
    ...plan.meals.map((meal): SampleRow => ({ table: 'meals', patch: { planId, ...meal } })),
    ...plan.guests.map((guest): SampleRow => ({ table: 'guest_meals', patch: { planId, ...guest } })),
  ];
}

export const listRows = (items: ListItem[]): SampleRow[] =>
  items.map(({ id, weekPlanId, neededGrams, ...rest }) => ({
    table: 'list_items',
    id,
    patch: { ...rest, planId: weekPlanId, neededG: neededGrams, dropped: false },
  }));

/** Each lot keeps its short id, so that tests can name it. */
export function lotRows(stock: StockItem[], today: string): SampleRow[] {
  return stock.flatMap((s) => {
    const writes = toWrites(
      [
        {
          do: 'enter',
          ingredientId: s.ingredientId,
          grams: s.grams,
          packGrams: s.grams,
          rough: false,
          opened: s.opened,
          place: s.place,
          origin: 'entry',
          ref: s.id,
          ...(s.useBy && { useBy: s.useBy }),
        },
      ],
      [],
      [],
      new Map(),
      'seed' as Id,
      today,
    );
    if ('refused' in writes) return [];
    const [lot, move] = writes;
    const fixed = { lotId: s.id, kind: 'add', ref: s.id, op: 'seed' };
    return [
      { table: 'stock_lots', id: s.id, patch: lot!.patch },
      { table: 'stock_moves', id: rowId('stock_moves', fixed), patch: { ...move!.patch, lotId: s.id } },
    ] satisfies SampleRow[];
  });
}
