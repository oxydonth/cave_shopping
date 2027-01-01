// An invented week for any day, and what goes with it.
import type { Id, ListItem, Meal, StockItem, WeekInput, WeekPlan } from '../../domain/types.ts';
import { addDays, allocate, createPortioner, diffDays, mealKey, toPacks } from '../model/logic.ts';
import { ingredients, people, recipes } from './data.ts';

const BREAKFASTS = ['porridge', 'egg-bread'];
const LUNCHES = ['lentil-soup', 'barley-risotto', 'ash'];
const DINNERS = ['chicken-tray', 'adas-polo', 'trout-fennel', 'barley-risotto', 'lentil-soup'];

export type WeekOptions = Partial<Pick<WeekInput, 'keep' | 'guests'>> & { seed?: number };

/** Both people eat the same, one batch per meal of a day. Meals in `keep` stay. */
export function makeWeek(
  id: Id,
  weekStart: string,
  shoppingDay: string,
  { seed = 0, keep, guests = [] }: WeekOptions = {},
): WeekPlan {
  const plan: WeekPlan = { id, weekStart, shoppingDay, batches: [], meals: [], guests: [] };
  const kept = new Map(keep?.meals.map((m) => [mealKey(m), m]));
  for (let day = 0; day < 7; day++) {
    const date = addDays(weekStart, day);
    for (const [slot, pool] of [
      ['breakfast', BREAKFASTS],
      ['lunch', LUNCHES],
      ['dinner', DINNERS],
    ] as const) {
      const batchId = `${id}-${day}-${slot}`;
      const meals = people.map((p, n): Meal => {
        const fixed = kept.get(`${p.id}|${date}|${slot}`);
        return fixed ?? { personId: p.id, date, slot, kind: 'batch', batchId, share: n === 0 ? 0.55 : 0.45 };
      });
      plan.meals.push(...meals);
      // A kept pot keeps its id, also where the other person's meal from it is new.
      if (meals.some((m) => m.batchId === batchId) && !keep?.batches.some((b) => b.id === batchId)) {
        const recipeId = pool[(day + seed) % pool.length]!;
        plan.batches.push({ id: batchId, recipeId, scale: 1, cookDate: date });
      }
    }
  }
  for (const batch of keep?.batches ?? []) {
    if (plan.meals.some((m) => m.batchId === batch.id)) plan.batches.push(batch);
  }
  plan.guests = guests.flatMap((g) => {
    const batchId = plan.meals.find((m) => m.date === g.date && m.slot === g.slot)?.batchId;
    return batchId ? [{ ...g, batchId }] : [];
  });
  return createPortioner(people, recipes, ingredients).solve(plan).plan;
}

/** Batches of days before `today` are cooked. */
export const cookBefore = (plan: WeekPlan, today: string): WeekPlan => ({
  ...plan,
  batches: plan.batches.map((b) => (diffDays(b.cookDate, today) > 0 ? { ...b, cooked: true } : b)),
});

const lot = (ingredientId: Id, grams: number, more?: Partial<StockItem>): StockItem => ({
  id: `lot-${ingredientId}`,
  ingredientId,
  grams,
  opened: false,
  useBy: null,
  place: 'cupboard',
  level: 'exact',
  ...more,
});

export const makeStock = (today: string): StockItem[] => [
  lot('rice', 800, { opened: true }),
  lot('oats', 300, { opened: true }),
  lot('oil', 500, { opened: true }),
  lot('lentils', 500),
  // A little of a speciality item: it is refilled.
  lot('barberry', 25),
  // Ends before the dish it is for: frozen until then.
  lot('chicken', 300, { place: 'fridge', useBy: today }),
  lot('yoghurt', 200, { place: 'fridge', opened: true, useBy: addDays(today, 2) }),
  lot('carrot', 400, { place: 'fridge', useBy: addDays(today, 5) }),
];

/** What the plan still needs, as list rows; shops in turn if two are given. */
export function makeList(
  plan: WeekPlan,
  stock: StockItem[],
  today: string,
  chains: readonly string[] = [],
  open: WeekPlan[] = [],
): ListItem[] {
  const { needs } = allocate(plan, stock, recipes, ingredients, today, { open });
  const { items } = toPacks(needs, (id) => ingredients.get(id)!.packs, {
    ingredients,
    shoppingDay: plan.shoppingDay,
  });
  return items.map((item, n) => ({
    ...item,
    weekPlanId: plan.id,
    chain: chains.length ? chains[n % chains.length]! : null,
  }));
}
