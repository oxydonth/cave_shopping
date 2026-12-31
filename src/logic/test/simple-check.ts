// A second, deliberately simple check of calories and protein, written without the validator's code.
import { addDays } from '../../domain/dates.ts';
import type { Id, Ingredient, Person, Recipe, WeekPlan } from '../../domain/types.ts';

const SMALLEST = { breakfast: 0.5, lunch: 0.5, dinner: 0.5, snack: 0.4 };
const LARGEST = { breakfast: 1.8, lunch: 1.8, dinner: 1.8, snack: 2 };
const PLATE = { breakfast: 600, lunch: 850, dinner: 850, snack: 400 };

/** Sentences about everything that is wrong; for weeks without skipped meals or meals out. */
export function simpleCheck(
  plan: WeekPlan,
  people: Person[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
): string[] {
  const wrong: string[] = [];
  const given = new Map<Id, number>();
  for (const guest of plan.guests) {
    const scale = plan.batches.find((batch) => batch.id === guest.batchId)!.scale;
    given.set(guest.batchId, (given.get(guest.batchId) ?? 0) + guest.servings / 2 / scale);
  }
  for (const person of people) {
    const target = person.dailyKcal - person.bufferKcal;
    let week = 0;
    for (let n = 0; n < 7; n++) {
      const date = addDays(plan.weekStart, n);
      let kcal = 0;
      let protein = 0;
      for (const meal of plan.meals) {
        if (meal.personId !== person.id || meal.date !== date) continue;
        const batch = plan.batches.find((one) => one.id === meal.batchId)!;
        given.set(batch.id, (given.get(batch.id) ?? 0) + meal.share!);
        let weight = 0;
        for (const row of recipes.get(batch.recipeId)!.items) {
          if (row.plate && meal.without?.includes(row.ingredientId)) continue;
          const food = ingredients.get(row.ingredientId)!;
          let grams = row.grams * batch.scale;
          if (food.pieceStep) {
            const piece = food.gramsPerPiece! * food.edibleShare;
            grams = Math.max(1, Math.round(grams / piece / food.pieceStep)) * food.pieceStep * piece;
          }
          kcal += (grams * meal.share! * food.per100g.kcal) / 100;
          protein += (grams * meal.share! * food.per100g.protein) / 100;
          weight += grams * meal.share! * (food.cookedFactor ?? 1);
        }
        const servings = meal.share! * batch.scale * 2;
        const at = `${person.id} ${date} ${meal.slot}`;
        if (servings < SMALLEST[meal.slot] - 1e-4) wrong.push(`${at}: only ${servings} servings`);
        if (servings > LARGEST[meal.slot] + 1e-4) wrong.push(`${at}: ${servings} servings`);
        if (weight > PLATE[meal.slot] + 0.01) wrong.push(`${at}: ${weight} g on the plate`);
      }
      if (Math.abs(kcal / target - 1) > 0.030001) wrong.push(`${person.id} ${date}: ${kcal} of ${target}`);
      if (protein < person.proteinMinG * 0.999) wrong.push(`${person.id} ${date}: ${protein} g of protein`);
      week += kcal;
    }
    if (Math.abs(week / 7 / target - 1) > 0.010001) wrong.push(`${person.id}: ${week} in the week`);
  }
  for (const [id, share] of given)
    if (share > 1.000001 || share < 0.98) wrong.push(`batch ${id}: ${share} given`);
  return wrong;
}
