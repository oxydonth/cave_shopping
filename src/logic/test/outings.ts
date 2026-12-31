// privacy: sample-data
// Invented weeks that have been shopped for and partly cooked, for meals out.
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import { addDays } from '../../domain/dates.ts';
import type { DateStr, Person, StockItem, WeekInput, WeekPlan } from '../../domain/types.ts';
import { buildWeek } from '../build.ts';
import type { EatOutContext } from '../eatOut.ts';
import { toPacks } from '../packs.ts';
import { allocate, stockAfterCooking, stockAfterShopping } from '../stock.ts';
import { WEEK_START, person, weekInput } from './inputs.ts';

export const dayAt = (n: number): DateStr => addDays(WEEK_START, n);
export const couple = (one: Partial<Person> = {}, other: Partial<Person> = {}): Person[] => [
  person('person-a', 1750, one),
  person('person-b', 2650, other),
];
export interface Running {
  plan: WeekPlan;
  ctx: EatOutContext;
}

/** A week as it stands on a day: dishes of earlier days are cooked, and so are the named ones. */
export function runningWeek(
  seed: number,
  today: DateStr,
  bought: boolean,
  more: Partial<WeekInput> = {},
  isCooked: (batch: WeekPlan['batches'][number]) => boolean = () => false,
): Running {
  const input = weekInput(seed, more.people ?? couple(), { recipes, ingredients, ...more });
  const built = buildWeek(input);
  const plan = 'plan' in built ? built.plan : built.closest;
  let stock: StockItem[] = input.stock;
  const { open, freezerGrams, shoppingDay } = input;
  if (bought) {
    const { needs } = allocate(plan, stock, recipes, ingredients, shoppingDay, { open, freezerGrams });
    const { items } = toPacks(needs, () => null, { ingredients, shoppingDay });
    stock = stockAfterShopping(items, stock, ingredients, shoppingDay);
  }
  const batches = plan.batches.map((batch) => ({ ...batch }));
  const now = { ...plan, batches };
  for (const batch of [...batches].sort((a, b) => a.cookDate.localeCompare(b.cookDate))) {
    if (!(batch.cookDate < today || isCooked(batch))) continue;
    if (bought)
      stock = stockAfterCooking(now, batch.id, stock, recipes, ingredients, batch.cookDate, { open });
    batch.cooked = true;
  }
  const cooked = new Set(batches.filter((batch) => batch.cooked).map((batch) => batch.id));
  const keep = {
    batches: batches.filter((batch) => batch.cooked),
    meals: plan.meals.filter((meal) => meal.date < today || cooked.has(meal.batchId ?? '')),
  };
  return { plan: now, ctx: { ...input, today, stock, keep, bought } };
}
