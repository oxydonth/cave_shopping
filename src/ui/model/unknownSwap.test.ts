// privacy: sample-data. Invented households.
// A pot with a swap to a food that this phone does not know, from a newer app. Each entry point is asked
// twice: with that pot, and with a dish in its place that is unknown as a whole. Both must give the same.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import { rng } from '../../domain/random.ts';
import type { Batch, Id, Person, WeekPlan } from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { couple, dayAt, runningWeek } from '../../logic/test/outings.ts';
import { runs } from '../../logic/test/random-week.ts';
import { effects, told } from '../eating-out/told.ts';
import { createFakePort } from '../fake/index.tsx';
import type { Snapshot } from '../port.ts';
import { affectedMeals } from './affected.ts';
import { deriveAll, toFreeze } from './deriveList.ts';
import { fixInput, fixWeek, gapsOf } from './fixWeek.ts';
import { cookUses } from './inventory.ts';
import {
  allocate,
  createPortioner,
  deriveSwaps,
  eatOut,
  fitFor,
  mealKey,
  notFor,
  recipeLabels,
  validateWeek,
} from './logic.ts';
import { mainAction } from './mainAction.ts';
import { mealsFor } from './shopping.ts';
import { swapCandidates } from './swapCandidates.ts';
import { unknownMeals } from './unknown.ts';
import { dayRows, dayTotals, weekDates } from './weekView.ts';

const NEW = 'from-a-newer-app';
const base = createFakePort().getSnapshot();
const book = { recipes, ingredients };

/** All that the app works out from a week, by entry point. */
function entries(seed: number) {
  const random = rng(seed * 17);
  const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
  const n = Math.floor(random() * 6);
  const needs: Partial<Person> = seed % 2 === 0 ? { lactoseFree: { fine: [] } } : {};
  const { plan, ctx: running } = runningWeek(1 + (seed % 40), dayAt(n), random() < 0.6, {
    people: couple(needs),
  });
  const { today, stock } = running;
  // Cooked or not, more often one still to be eaten.
  const coming = plan.meals.filter((meal) => meal.batchId && meal.date >= today);
  const marked = new Set([pick(coming).batchId!, ...(seed % 3 === 0 ? [pick(plan.batches).id] : [])]);
  const mark = (batch: Batch, how: (batch: Batch) => Batch) => (marked.has(batch.id) ? how(batch) : batch);
  const bySwap = (batch: Batch): Batch => {
    const { items } = recipes.get(batch.recipeId)!;
    return { ...batch, swaps: { ...batch.swaps, [items[seed % items.length]!.ingredientId]: NEW } };
  };
  const byDish = ({ id, scale, cookDate, cooked }: Batch): Batch => ({
    id,
    scale,
    cookDate,
    recipeId: NEW,
    ...(cooked !== undefined && { cooked }),
  });
  const meal = pick(coming.filter((one) => marked.has(one.batchId!)));
  // For some it is the dish that they eat every day.
  const { recipeId } = plan.batches.find((batch) => batch.id === meal.batchId)!;
  const people = running.people.map((person) =>
    seed % 3 === 1 && meal.slot !== 'dinner' && person.id === meal.personId
      ? { ...person, usual: { ...person.usual, [meal.slot]: { recipeId, servings: 1 } } }
      : person,
  );
  const ctx = { ...running, people };
  // Mostly a meal of the unknown pot.
  const out = seed % 4 === 0 ? pick(coming) : meal;
  const who = seed % 5 === 0 ? ['person-a', 'person-b'] : [out.personId];
  const beside = pick(coming);

  const ask = (how: (batch: Batch) => Batch) => {
    const week: WeekPlan = { ...plan, batches: plan.batches.map((batch) => mark(batch, how)) };
    const keep = { ...ctx.keep, batches: ctx.keep.batches.map((batch) => mark(batch, how)) };
    const s: Snapshot = {
      ...base,
      ...book,
      plans: [week],
      planInfo: new Map(),
      people,
      planningPeople: people.map((person) => ({ ...person, planningOnly: true as const })),
      stock,
      list: [],
      cookLogs: week.batches.map((batch) => ({
        id: batch.id,
        batchId: batch.id,
        group: '',
        netGrams: 900,
        potId: null,
      })) as unknown as Snapshot['cookLogs'],
    };
    const given = { ...ctx, keep };
    const lists = { plans: [week], planInfo: new Map(), list: [] };
    const problems = (of: WeekPlan) =>
      validateWeek(of, people, recipes, ingredients, { ...given, from: today });
    const built = () => {
      const kept = new Set(keep.meals.map(mealKey));
      const meals = week.meals.filter((one) => marked.has(one.batchId ?? '') && !kept.has(mealKey(one)));
      const pots = week.batches.filter(
        (batch) => marked.has(batch.id) && !keep.batches.some(({ id }) => id === batch.id),
      );
      const all = { batches: [...keep.batches, ...pots], meals: [...keep.meals, ...meals] };
      return buildWeek({ ...given, keep: all });
    };
    const options = () => eatOut(week, who, out.date, [out.slot], 'eatenOut', {}, given).options;
    return {
      allocate: () => allocate(week, stock, recipes, ingredients, today, { open: [] }),
      cooking: () => cookUses(week, [...marked], [], stock, recipes, ingredients, today),
      list: () => deriveAll(lists, stock, recipes, ingredients, today, null),
      toFreeze: () => toFreeze(lists, stock, recipes, ingredients, today),
      usedFor: () => [...ingredients.keys()].map((id) => mealsFor(week, id, recipes, ingredients, today)),
      check: () => problems(week),
      portions: () => createPortioner(people, recipes, ingredients).solve(week, { from: today }),
      build: built,
      eatOut: options,
      // The sentences after the meal out is stored.
      told: () =>
        options().map((option, chosen, all) => {
          const request = {
            who,
            date: out.date,
            slots: [out.slot],
            as: 'eatenOut' as const,
            kcalAssumed: {},
          };
          const context = { stock, open: [], freezerGrams: ctx.freezerGrams };
          const done = {
            opId: '',
            request,
            before: week,
            saved: '',
            options: all,
            chosen,
            trolley: '',
            context,
          };
          return [told(s, done, option), effects(s, today, done, option, given)];
        }),
      affected: () =>
        affectedMeals(s, today, true).map(({ key, because, leaveOut }) => [key, because, leaveOut]),
      days: () =>
        weekDates(week.weekStart).map((date) => [
          dayRows(s, week, date).map((row) => [row.key, !!row.unknown, row.people]),
          dayTotals(s, week, date),
        ]),
      mainAction: () => mainAction(s, week, today),
      unknownMeals: () => unknownMeals(s, [week], today).map(({ batchId, mealKey: key }) => [batchId, key]),
      swap: () =>
        [meal, beside].map((one) => {
          const tapped = { snapshot: s, plan: week, today };
          const found = swapCandidates({ ...tapped, mealKey: mealKey(one) });
          // Somebody who was out looks at what the other one has.
          const away: WeekPlan = {
            ...week,
            meals: week.meals.map(({ personId, date, slot, ...rest }) =>
              mealKey({ personId, date, slot }) === mealKey(one)
                ? { personId, date, slot, kind: 'eatenOut' as const }
                : { personId, date, slot, ...rest },
            ),
          };
          return [found, swapCandidates({ ...tapped, plan: away, mealKey: mealKey(one) })].map(
            // The old dish is offered again only where nobody knows that it is the same.
            ({ candidates }) => candidates.filter((c) => c.joins && marked.has(potAt(c.plan, one))),
          );
        }),
      fix: () => {
        const broken = { ...week, meals: week.meals.filter((one) => mealKey(one) !== mealKey(beside)) };
        const input = fixInput(s, broken, today);
        const result = buildWeek(input);
        const plan = 'plan' in result ? result.plan : result.closest;
        return [gapsOf(s, broken, today), fixWeek(s, broken, today, input, plan)];
      },
    };
  };
  const potAt = (of: WeekPlan, { personId, date, slot }: { personId: Id; date: string; slot: string }) =>
    of.meals.find((one) => one.personId === personId && one.date === date && one.slot === slot)?.batchId ??
    '';
  /** Without what tells the two apart: the name of the dish, and its swaps. */
  const plain = (found: unknown): unknown =>
    JSON.parse(
      JSON.stringify(found ?? null, (_, value: unknown) => {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
        const id = (value as { batchId?: Id; id?: Id }).batchId ?? (value as { id?: Id }).id ?? '';
        if (!marked.has(id)) return value;
        const apart = ['recipeId', 'swaps', 'ingredientId'];
        return Object.fromEntries(Object.entries(value).filter(([key]) => !apart.includes(key)));
      }),
    );
  return { swap: ask(bySwap), dish: ask(byDish), plain };
}

describe('a swap to a food that this phone does not know', () => {
  it('counts as an unknown dish at every entry point', { timeout: 300_000 }, () => {
    for (let seed = 1; seed <= runs(120); seed++) {
      const { swap, dish, plain } = entries(seed);
      for (const name of Object.keys(swap) as (keyof typeof swap)[])
        expect(plain(swap[name]()), `${name}, seed ${seed}`).toEqual(plain(dish[name]()));
    }
  });

  it('fits nobody, and is named to whoever asks', () => {
    for (const recipe of recipes.values()) {
      const swaps = { [recipe.items[0]!.ingredientId]: NEW };
      for (const person of couple({ lactoseFree: { fine: [] } })) {
        const fit = fitFor(recipe, person, ingredients, swaps);
        expect(fit.fits).toBe(false);
        expect(fit.because).toContainEqual({ ingredientId: NEW });
        expect(notFor(recipe, swaps, person, ingredients)).toContain(NEW);
      }
      const known = new Set(recipeLabels(recipe, ingredients));
      expect(recipeLabels(recipe, ingredients, swaps).every((label) => known.has(label))).toBe(true);
    }
  });

  it('stays when the other products of the pot are worked out', () => {
    const { plan, ctx } = runningWeek(3, dayAt(-1), false);
    const people = ctx.people.map((person) => ({ ...person, lactoseFree: { fine: [] } }));
    const batches = plan.batches.map((batch) => ({
      ...batch,
      swaps: { [recipes.get(batch.recipeId)!.items[0]!.ingredientId]: NEW },
    }));
    const { plan: next } = deriveSwaps({ ...plan, batches }, people, recipes, ingredients, dayAt(-1));
    next.batches.forEach((batch, at) => expect(batch.swaps).toMatchObject(batches[at]!.swaps));
  });
});
