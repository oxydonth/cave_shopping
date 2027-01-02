// "Took the ordinary one": the lactose-free product was not to be had, or not what came home
// (docs/plans/lactose-free.md, "Sold out"). What is stored is what is in the pot, so it changes the
// pots at once. Each function here gives the writes of one edit, and of one Undo.
import type {
  Batch,
  DateStr,
  Id,
  ListItem,
  Meal,
  Recipe,
  Swaps,
  WeekPlan,
  Write,
} from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
// Not from the index: that would put the whole sync engine into the release.
import { rowId } from '../../sync/ids.ts';
import type { Snapshot } from '../port.ts';
import { affectedMeals } from './affected.ts';
import { saysFree } from './potSwaps.ts';
import { currentPlans, packsOf } from './deriveList.ts';
import { asOrdinary, diffDays, eatersOf, potOf, swapsFor, toPacks } from './logic.ts';

type Pots = Pick<Snapshot, 'plans' | 'planInfo' | 'recipes'>;

export interface Pot {
  plan: WeekPlan;
  batch: Batch;
  recipe: Recipe;
}

/** Every pot that is still to be cooked, today's included: those that food from the shop is for. */
const toCook = (s: Pots, today: DateStr): Pot[] =>
  currentPlans(s).flatMap((plan) =>
    plan.batches.flatMap((batch): Pot[] => {
      const recipe = s.recipes.get(batch.recipeId);
      return recipe && !batch.cooked && batch.cookDate >= today ? [{ plan, batch, recipe }] : [];
    }),
  );

const byDay = (a: Pot, b: Pot) =>
  a.batch.cookDate.localeCompare(b.batch.cookDate) || a.batch.id.localeCompare(b.batch.id);

/** The pots that hold this version: all of them change together, one pack or two. */
export const potsWith = (s: Pots, version: Id, today: DateStr): Pot[] =>
  toCook(s, today)
    .filter(({ batch }) => potOf(s.recipes, batch)!.items.some((row) => row.ingredientId === version))
    .sort(byDay);

/** What people have said on the pot itself, not what only the record of a cooking says. */
const tapped = (batch: Batch): readonly Id[] => batch.records?.tapped ?? batch.ordinary ?? [];

/**
 * The pots that warn of the ordinary one of this food because somebody tapped it: all that are not
 * cooked, also after their day, and a cooked one while somebody eats from it. Never one that the
 * record of a cooking says was cooked with it.
 */
export const tookOrdinary = (s: Pots & Pick<Snapshot, 'ingredients'>, food: Id, today: DateStr): Pot[] =>
  currentPlans(s)
    .flatMap((plan) =>
      plan.batches.flatMap((batch): Pot[] => {
        const recipe = s.recipes.get(batch.recipeId);
        const isToEat = () =>
          batch.cookDate >= today || plan.meals.some((m) => m.batchId === batch.id && m.date >= today);
        // Of a pot that an app from before cooked there is no record: what it holds is what is stored.
        const isOpen = !batch.cooked || (!!batch.records && isToEat());
        const isRecorded = batch.records?.said.some((one) => !saysFree(one, food, s));
        return recipe && isOpen && !isRecorded && tapped(batch).includes(food)
          ? [{ plan, batch, recipe }]
          : [];
      }),
    )
    .sort(byDay);

const stored = (swaps: Swaps) => (Object.keys(swaps).length > 0 ? swaps : null);

const withOrdinary = (s: Snapshot, { batch, recipe }: Pot, food: Id): Batch => {
  const ordinary = [...new Set([...(batch.ordinary ?? []), food])].sort();
  return { ...batch, ordinary, swaps: asOrdinary(recipe, batch.swaps, ordinary, s.ingredients) };
};

/** The days on which somebody eats from the pot, from today; without a meal the day it is cooked. */
export function daysOf({ plan, batch }: Pot, today: DateStr): DateStr[] {
  const days = plan.meals
    .filter((meal) => meal.kind === 'batch' && meal.batchId === batch.id && meal.date >= today)
    .map((meal) => meal.date);
  return days.length > 0 ? [...new Set(days)].sort() : [batch.cookDate];
}

/** A day within a sentence: the weekday while that says which one. */
export const sentenceDay = (date: DateStr, today: DateStr): string => {
  const ahead = diffDays(today, date);
  return formatDate(date, ahead >= 0 && ahead < 7 ? 'weekday' : 'day');
};

export interface Consequence {
  pot: Pot;
  /** The days on which somebody eats from it, from today; without a meal the day it is cooked. */
  days: DateStr[];
  /** The first meal from today, which the swap page takes for the whole pot. */
  meal?: Meal;
  /** Who should then not eat it, each with their first meal of it. */
  notFor: Meal[];
  /** Who should then leave it off the plate. */
  leftOff: Meal[];
}

/** What taking the ordinary one would mean, said as the warnings will say it afterwards. */
export function consequences(s: Snapshot, version: Id, today: DateStr): Consequence[] {
  const food = s.ingredients.get(version)?.versionOf;
  if (food === undefined) return [];
  const pots = potsWith(s, version, today);
  const changed = new Map(pots.map((pot) => [pot.batch.id, withOrdinary(s, pot, food)]));
  const plans = s.plans.map((plan) => ({
    ...plan,
    batches: plan.batches.map((batch) => changed.get(batch.id) ?? batch),
  }));
  const affected = affectedMeals({ ...s, plans }, today);
  return pots.map((pot) => {
    const meals = pot.plan.meals
      .filter((meal) => meal.kind === 'batch' && meal.batchId === pot.batch.id && meal.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date));
    const first = new Map<Id, Meal>();
    const off = new Map<Id, Meal>();
    for (const { batch, meal, because, leaveOut } of affected) {
      if (batch.id !== pot.batch.id) continue;
      const found = because.some((b) => b.ingredientId === food)
        ? first
        : leaveOut.includes(food)
          ? off
          : null;
      if (found && !found.has(meal.personId)) found.set(meal.personId, meal);
    }
    return {
      pot,
      days: daysOf(pot, today),
      ...(meals[0] && { meal: meals[0] }),
      notFor: [...first.values()],
      leftOff: [...off.values()],
    };
  });
}

export interface Taken {
  /** The list row of the ordinary food, written as the app writes its calculated rows. */
  listed: Write[];
  puts: Write[];
}

/**
 * The ordinary one taken instead of what the row asks for, or found to be in the trolley for it:
 * every pot with the version holds the ordinary food, and the list has it as taken.
 */
export function takeOrdinary(s: Snapshot, item: ListItem, today: DateStr): Taken {
  const version = item.ingredientId ?? '';
  const food = s.ingredients.get(version)?.versionOf;
  const plan = s.plans.find((p) => p.id === item.weekPlanId);
  if (food === undefined || !plan) return { listed: [], puts: [] };
  const pots = potsWith(s, version, today).map((pot): Write => {
    const batch = withOrdinary(s, pot, food);
    return {
      table: 'batches',
      id: batch.id,
      patch: { ordinary: batch.ordinary, swaps: stored(batch.swaps ?? {}) },
    };
  });
  // A ticked row of the version is not what is in the trolley: it is the ordinary one.
  const taken = item.checked ? packsOf(item) : null;
  const grams = taken
    ? taken.reduce((sum, p) => sum + p.grams * p.count, 0)
    : (item.neededGrams ?? item.packs.reduce((sum, p) => sum + p.grams * p.count, 0));
  const packs =
    taken ??
    toPacks([{ ingredientId: food, grams, firstUse: today }], () => null, {
      ingredients: s.ingredients,
      shoppingDay: plan.shoppingDay,
    }).items[0]?.packs;
  if (!packs) return { listed: [], puts: pots };
  // A row of its own beside every one that is there already: 1, 11, 21, …
  const { list } = item;
  const held = new Set(
    s.list
      .filter((r) => r.weekPlanId === plan.id && r.source === 'plan' && r.list === list)
      .filter((r) => r.ingredientId === food)
      .map((r) => r.part),
  );
  let part = 1;
  while (held.has(part)) part += 10;
  const key = { planId: plan.id, source: 'plan' as const, list, ingredientId: food, part };
  const id = rowId('list_items', key);
  const row = { ...key, text: '', packs, chain: item.chain, neededG: grams, dropped: false };
  const checkedPacks = packs.map((p) => ({ ...p, on: item.checkedPacks?.[0]?.on ?? today }));
  const tick: Write = { table: 'list_items', id, patch: { checked: true, checkedPacks } };
  const untick: Write[] = item.checked
    ? [{ table: 'list_items', id: item.id, patch: { checked: false, checkedPacks: null } }]
    : [];
  // As a row that the app calculates and a person ticks: then Undo takes it away as it takes those.
  return { listed: [{ table: 'list_items', id, patch: row }], puts: [...pots, ...untick, tick] };
}

/** The lactose-free one was had after all: the pots hold it again where somebody needs it. */
export function gotLactoseFree(s: Snapshot, food: Id, today: DateStr): Write[] {
  return tookOrdinary(s, food, today).map(({ plan, batch, recipe }): Write => {
    const ordinary = tapped(batch).filter((id) => id !== food);
    const eaters = eatersOf(batch, plan.meals, s.people);
    const wanted = swapsFor(recipe, eaters, s.ingredients, batch.swaps, ordinary);
    const swaps = { ...batch.swaps };
    for (const { ingredientId: id } of recipe.items) {
      const used = swaps[id] ?? id;
      if ((s.ingredients.get(used)?.versionOf ?? used) !== food) continue;
      if (wanted[id] === undefined) delete swaps[id];
      else swaps[id] = wanted[id];
    }
    return {
      table: 'batches',
      id: batch.id,
      patch: { ordinary: ordinary.length > 0 ? ordinary : null, swaps: stored(swaps) },
    };
  });
}
