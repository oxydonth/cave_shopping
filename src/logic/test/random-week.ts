// privacy: sample-data
// Random households and weeks from the invented pool. Dishes are drawn without looking at calories,
// so many of these weeks cannot be portioned at all.
import { addDays } from '../../domain/dates.ts';
import { rng } from '../../domain/random.ts';
import type {
  Avoid,
  Batch,
  GuestMeal,
  Id,
  Meal,
  Person,
  Recipe,
  Slot,
  WeekPlan,
} from '../../domain/types.ts';
import { fitFor } from '../fit.ts';
import { DAYS_PER_DISH, MEALS_PER_BATCH } from '../limits.ts';
import { poolIngredients, poolRecipes } from './pool.ts';

export interface RandomOptions {
  avoided?: number;
  guests?: boolean;
  mealsOut?: boolean;
  /** Only dishes whose food lasts from the day before the week, with a freezer or without one. */
  lasting?: 'withFreezer' | 'withoutFreezer';
}
export interface RandomWeek {
  people: Person[];
  plan: WeekPlan;
}

const WEEK_START = '2027-01-10';
const FOODS = [...poolIngredients.values()].filter((food) => food.id !== 'rapeseed-oil');
const RECIPES = [...poolRecipes.values()];

function randomPerson(random: () => number, id: Id, avoided: number): Person {
  const dailyKcal = Math.round(1500 + 1500 * random());
  const bufferKcal = random() < 0.5 ? 0 : Math.round(dailyKcal * 0.15 * random());
  const breakfast = 0.2 + 0.1 * random();
  const lunch = 0.25 + 0.1 * random();
  const snack = 0.05 + 0.1 * random();
  const avoids = Array.from({ length: avoided }, (): Avoid => {
    const food = FOODS[Math.floor(random() * FOODS.length)]!;
    const when = random();
    return {
      what: food.family && random() < 0.5 ? { family: food.family } : { ingredientId: food.id },
      when: when < 0.4 ? 'always' : when < 0.8 ? 'raw' : 'cooked',
    };
  });
  return {
    id,
    dailyKcal,
    bufferKcal,
    proteinMinG: Math.round(((dailyKcal - bufferKcal) * (0.1 + 0.07 * random())) / 4),
    slotShares: { breakfast, lunch, snack, dinner: 1 - breakfast - lunch - snack },
    excludedLabels: [],
    excludedRecipes: [],
    avoids,
    usual: {},
  };
}

function lasts(recipe: Recipe, days: number, hasFreezer: boolean): boolean {
  return recipe.items.every(({ ingredientId, raw, plate }) => {
    const { keepsDays, rawAnimal, aisle } = poolIngredients.get(ingredientId)!;
    if (aisle === 'frozen') return hasFreezer;
    if (days <= keepsDays.closed || (raw && plate && !rawAnimal)) return true;
    return !raw && keepsDays.frozen !== undefined && hasFreezer;
  });
}

export function randomWeek(seed: number, options: RandomOptions = {}): RandomWeek {
  const random = rng(seed * 7919);
  const people = ['person-a', 'person-b'].map((id) => randomPerson(random, id, options.avoided ?? 0));
  const fits = new Map(
    people.map((person) => [
      person.id,
      new Set(
        RECIPES.filter((recipe) => fitFor(recipe, person, poolIngredients).fits).map((recipe) => recipe.id),
      ),
    ]),
  );
  const batches: Batch[] = [];
  const meals: Meal[] = [];
  const dinners = new Set<Id>();
  const date = (n: number) => addDays(WEEK_START, n);

  const isOut = (personId: Id, n: number, slot: Slot) =>
    meals.some((meal) => meal.personId === personId && meal.date === date(n) && meal.slot === slot);
  const eaters = (n: number, slot: Slot) => people.filter((person) => !isOut(person.id, n, slot));
  if (options.mealsOut)
    for (let left = Math.floor(random() * 3); left > 0; left--) {
      const { id: personId, dailyKcal, slotShares } = people[Math.floor(random() * 2)]!;
      const slot: Slot = random() < 0.5 ? 'lunch' : 'dinner';
      const n = Math.floor(random() * 7);
      if (isOut(personId, n, slot)) continue;
      const at = { personId, date: date(n), slot };
      if (random() < 0.2) meals.push({ ...at, kind: 'skipped' });
      else {
        const kcalAssumed = Math.round(dailyKcal * slotShares[slot] * (0.75 + 0.6 * random()));
        meals.push({ ...at, kind: 'eatenOut', kcalAssumed });
      }
    }

  const recipeOf = (batch: Batch) => poolRecipes.get(batch.recipeId)!;
  const timesFrom = (personId: Id, batch: Batch) =>
    meals.filter((meal) => meal.personId === personId && meal.batchId === batch.id).length;
  const daysWith = (personId: Id, recipeId: Id) => {
    const same = new Set(batches.filter((one) => one.recipeId === recipeId).map((one) => one.id));
    const eatenOn = meals.filter((meal) => meal.personId === personId && same.has(meal.batchId ?? ''));
    return new Set(eatenOn.map((meal) => meal.date)).size;
  };
  const eat = (persons: Person[], n: number, slot: Slot, batch: Batch) => {
    for (const { id: personId } of persons)
      meals.push({ personId, date: date(n), slot, kind: 'batch', batchId: batch.id });
  };
  const suits = (recipe: Recipe, persons: Person[]) =>
    persons.every((person) => fits.get(person.id)!.has(recipe.id));
  const keeps = (batch: Batch, persons: Person[], n: number) =>
    date(n) <= addDays(batch.cookDate, recipeOf(batch).leftovers.days) &&
    suits(recipeOf(batch), persons) &&
    persons.every((person) => timesFrom(person.id, batch) < MEALS_PER_BATCH);
  const eatsOn = (person: Person, n: number, recipeId: Id) =>
    meals.some(
      (meal) =>
        meal.personId === person.id &&
        meal.date === date(n) &&
        batches.some((batch) => batch.id === meal.batchId && batch.recipeId === recipeId),
    );
  /** Cooks something the persons may eat, or joins the batch of the same dish and day. */
  const cook = (persons: Person[], n: number, slot: Slot): Batch | null => {
    const isPossible = (recipe: Recipe) => {
      if (!recipe.slots.includes(slot) || !suits(recipe, persons) || dinners.has(recipe.id)) return false;
      if (options.lasting && !lasts(recipe, n + 1, options.lasting === 'withFreezer')) return false;
      if (slot === 'dinner') return true;
      return persons.every(
        (person) => daysWith(person.id, recipe.id) < DAYS_PER_DISH && !eatsOn(person, n, recipe.id),
      );
    };
    const pool = RECIPES.filter(isPossible);
    const recipe = pool[Math.floor(random() * pool.length)];
    if (!recipe) return null;
    if (slot === 'dinner') dinners.add(recipe.id);
    const same = batches.find((batch) => batch.recipeId === recipe.id && batch.cookDate === date(n));
    if (same) return same;
    const batch: Batch = { id: `b${batches.length}`, recipeId: recipe.id, scale: 0, cookDate: date(n) };
    batches.push(batch);
    return batch;
  };

  const dinnerOf: (Batch | undefined)[] = [];
  const cooks = [true, false, false, false, false, false, false];
  for (let more = 4; more > 0;) {
    const n = 1 + Math.floor(random() * 6);
    if (cooks[n]) continue;
    cooks[n] = true;
    more--;
  }
  for (let n = 0; n < 7; n++) {
    const persons = eaters(n, 'dinner');
    if (persons.length === 0) continue;
    const before = dinnerOf[n - 1];
    const batch = !cooks[n] && before && keeps(before, persons, n) ? before : cook(persons, n, 'dinner');
    if (!batch) continue;
    dinnerOf[n] = batch;
    eat(persons, n, 'dinner', batch);
  }
  for (let n = 0; n < 7; n++) {
    const persons = eaters(n, 'lunch');
    const before = dinnerOf[n - 1];
    if (persons.length > 0) {
      const leftover = before && before !== dinnerOf[n] && keeps(before, persons, n) ? before : null;
      const batch = leftover ?? cook(persons, n, 'lunch');
      if (batch) eat(persons, n, 'lunch', batch);
    }
    for (const slot of ['breakfast', 'snack'] as const)
      for (const person of people) {
        const batch = cook([person], n, slot);
        if (batch) eat([person], n, slot, batch);
      }
  }

  const guests: GuestMeal[] = [];
  if (options.guests && random() < 0.4) {
    const n = Math.floor(random() * 7);
    const batch = dinnerOf[n];
    if (batch)
      guests.push({
        date: date(n),
        slot: 'dinner',
        batchId: batch.id,
        servings: 1 + Math.floor(random() * 3),
      });
  }
  const plan: WeekPlan = {
    id: `random-${seed}`,
    weekStart: WEEK_START,
    shoppingDay: addDays(WEEK_START, -1),
    batches,
    meals,
    guests,
  };
  return { people, plan };
}

/** Long tests: a fifth of the runs on pull requests, see docs/DEVELOPMENT.md. */
export const isSmall = (import.meta.env as Record<string, unknown> | undefined)?.SIM_SIZE === 'small';
export const runs = (full: number): number => (isSmall ? Math.ceil(full / 5) : full);
