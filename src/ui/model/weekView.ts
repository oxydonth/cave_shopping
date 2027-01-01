// What the week page and the meal sheet show of a plan. Pure: amounts come from
// `logic.ts`, texts are put together by the screens.
import type { Batch, DateStr, Id, Meal, Recipe, Slot, WeekPlan } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { addDays, isKnown, itemsForBatch, mealKey, mealNutrition, SLOTS } from './logic.ts';
import { personName } from './names.ts';

/** WP-4: how far a day may be from what planned meals aim at and still be "on target". */
const DAY_TOLERANCE = 0.03;

export const weekDates = (weekStart: DateStr): DateStr[] =>
  Array.from({ length: 7 }, (_, n) => addDays(weekStart, n));

export interface Member {
  id: Id;
  name: string;
  me: boolean;
}

/** The household, the signed-in person first. */
export function members(s: Pick<Snapshot, 'people' | 'profiles' | 'me'>): Member[] {
  return s.people
    .map((p) => ({ id: p.id, name: personName(s.profiles, p.id), me: p.id === s.me }))
    .sort((a, b) => Number(b.me) - Number(a.me));
}

export interface Portion extends Member {
  meal: Meal;
  kcal: number;
  /** Plate items this person goes without. */
  without: Id[];
  /** Weight on the plate, once the dish is cooked and weighed. */
  grams?: number;
}

/** One line of a day: a dish (or a meal out) with everyone who has it. */
export interface DayRow {
  /** Meal key of the first person: what the meal sheet and the swap screen take. */
  key: string;
  slot: Slot;
  kind: Meal['kind'];
  batch?: Batch;
  recipe?: Recipe;
  people: Portion[];
  /** The whole household has it: no name is needed beside the dish. */
  all: boolean;
  leftovers: boolean;
  cooked: boolean;
  /** As entered, also where a cooked pot has less for them. */
  guests: number;
  /** Somebody here, of the household or a guest, gets clearly less of the cooked pot than planned. */
  short?: true;
  /** This phone does not know the dish, or one of its foods: nothing of it can be calculated. */
  unknown?: { name?: Recipe };
  /** No dish was left for this meal: nothing is planned, and it is not marked as out. */
  missing?: true;
}

export const batchById = (plan: WeekPlan, id: Id | undefined): Batch | undefined =>
  // The last one wins, as in the store.
  plan.batches.findLast((b) => b.id === id);

/** `undefined` until the pots of this dish are weighed. */
function plateWeight(s: Snapshot, plan: WeekPlan, meal: Meal): number | undefined {
  const net = s.cookLogs
    .filter((log) => log.batchId === meal.batchId)
    .reduce((sum, log) => sum + (log.netGrams ?? 0), 0);
  if (!net || !meal.batchId) return undefined;
  const key = mealKey(meal);
  const plate = itemsForBatch(plan, meal.batchId, s.recipes, s.ingredients)
    .flatMap((item) => item.plate ?? [])
    .filter((part) => part.mealKey === key)
    .reduce((sum, part) => sum + part.grams, 0);
  return net * (meal.share ?? 0) + plate;
}

export function dayRows(s: Snapshot, plan: WeekPlan, date: DateStr): DayRow[] {
  const household = members(s);
  const rows = new Map<string, DayRow>();
  for (const slot of SLOTS) {
    for (const member of household) {
      const planned = plan.meals.find((m) => m.date === date && m.slot === slot && m.personId === member.id);
      // Usually eaten and not in the plan: it stays open until a dish or a meal out is chosen (WP-4).
      const usual = s.people.find((p) => p.id === member.id)!.slotShares[slot] > 0;
      if (!planned && !usual) continue;
      const meal: Meal = planned ?? { personId: member.id, date, slot, kind: 'batch' };
      const batch = meal.kind === 'batch' ? batchById(plan, meal.batchId) : undefined;
      const dish = batch && s.recipes.get(batch.recipeId);
      const unknown = batch !== undefined && !isKnown(s, batch);
      const recipe = unknown ? undefined : dish;
      const group = `${slot}|${meal.kind}|${meal.batchId ?? ''}|${!planned}`;
      let row = rows.get(group);
      if (!row) {
        row = {
          key: mealKey(meal),
          slot,
          kind: meal.kind,
          ...(batch && { batch }),
          ...(recipe && { recipe }),
          ...(unknown && { unknown: dish ? { name: dish } : {} }),
          people: [],
          all: false,
          leftovers: batch !== undefined && batch.cookDate < date,
          cooked: batch?.cooked === true,
          guests: plan.guests
            .filter((g) => g.date === date && g.slot === slot && g.batchId === meal.batchId)
            .reduce((sum, g) => sum + g.servings, 0),
          ...(!planned && { missing: true }),
        };
        rows.set(group, row);
      }
      // A meal whose dish is gone has no numbers.
      const known = planned && (meal.kind !== 'batch' || recipe !== undefined);
      const grams = batch?.cooked && recipe ? plateWeight(s, plan, meal) : undefined;
      row.people.push({
        ...member,
        meal,
        kcal: known ? mealNutrition(plan, mealKey(meal), s.recipes, s.ingredients, s.people).kcal : 0,
        without: meal.without ?? [],
        ...(grams !== undefined && { grams }),
      });
      row.all = row.people.length === household.length;
      if (batch?.short?.includes(mealKey(meal))) row.short = true;
    }
  }
  for (const row of rows.values()) {
    const sitting = `${date}|${row.slot}`;
    row.guests = row.batch?.invited?.[sitting] ?? row.guests;
    if (row.batch?.short?.includes(sitting)) row.short = true;
  }
  return [...rows.values()];
}

export interface DayTotal extends Member {
  kcal: number;
  /** kcal above (+) or below (−) what planned meals aim at; 0: on target. */
  off: number;
  /** A dish nobody here can calculate is not in `kcal`: it is more, and no target can be judged. */
  more?: true;
}

/** Of each person with a meal on this day; where all are skipped, there is no target to miss. */
export function dayTotals(s: Snapshot, plan: WeekPlan, date: DateStr): DayTotal[] {
  const rows = dayRows(s, plan, date).filter((r) => r.kind !== 'skipped');
  return members(s).flatMap((member) => {
    const own = rows.flatMap((r) => r.people).filter((p) => p.id === member.id);
    if (!own.length) return [];
    const kcal = own.reduce((sum, p) => sum + p.kcal, 0);
    const more = rows.some((r) => r.unknown && r.people.some((p) => p.id === member.id));
    if (more) return [{ ...member, kcal, off: 0, more }];
    const person = s.people.find((p) => p.id === member.id)!;
    const target = person.dailyKcal - person.bufferKcal;
    const off = Math.abs(kcal - target) <= DAY_TOLERANCE * target ? 0 : kcal - target;
    return [{ ...member, kcal, off: target > 0 ? off : 0 }];
  });
}

/** The dish that stands for a closed day: dinner, else the next meal with a dish. */
export function mainDish(rows: DayRow[]): DayRow[] {
  for (const slot of ['dinner', 'lunch', 'snack', 'breakfast'] as const) {
    const found = rows.filter((r) => r.slot === slot);
    if (found.length) return found;
  }
  return [];
}
