// privacy: sample-data
import { describe, expect, it, vi } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { recipes } from '../data/recipes/index.ts';
import { rng } from '../domain/random.ts';
import type { Id, Problem, Slot, StockItem, WeekPlan } from '../domain/types.ts';
import { buildWeek } from './build.ts';
import { eatOut, type EatOutContext, type EatOutOption } from './eatOut.ts';
import { DAY_TOLERANCE, PORTION, SLOTS } from './limits.ts';
import { recipeLabels } from './fit.ts';
import { mealKey, nutrition, itemsForBatch } from './nutrition.ts';
import { freezerSpace } from './place.ts';
import { movesFor } from './eat-out/moves.ts';
import { look } from './eat-out/situation.ts';
import { allocate } from './stock.ts';
import { couple, dayAt, runningWeek, type Running } from './test/outings.ts';
import { weekInput } from './test/inputs.ts';
import { isSmall, runs } from './test/random-week.ts';

interface Work {
  solves: number;
  kitchens: number;
  allocations: number;
  /** Of a whole week, also those within solving. */
  checks: number;
  /** Foods and recipes looked up: grows with every loop over a week, wherever it is. */
  lookups: number;
}
const NO_WORK: Work = { solves: 0, kitchens: 0, allocations: 0, checks: 0, lookups: 0 };
const work = vi.hoisted((): Work => ({ solves: 0, kitchens: 0, allocations: 0, checks: 0, lookups: 0 }));
vi.mock('./portions.ts', async (original) => {
  const real = await original<typeof import('./portions.ts')>();
  const createPortioner: typeof real.createPortioner = (...args) => {
    const portioner = real.createPortioner(...args);
    return { ...portioner, solve: (...given) => (work.solves++, portioner.solve(...given)) };
  };
  return { ...real, createPortioner };
});
vi.mock('./week/kitchen.ts', async (original) => {
  const real = await original<typeof import('./week/kitchen.ts')>();
  const openKitchen: typeof real.openKitchen = (...args) => (work.kitchens++, real.openKitchen(...args));
  return { ...real, openKitchen };
});
vi.mock('./validate.ts', async (original) => {
  const real = await original<typeof import('./validate.ts')>();
  const counted =
    <A extends unknown[], R>(check: (...args: A) => R) =>
    (...args: A): R => (work.checks++, check(...args));
  return {
    ...real,
    validateWeek: counted(real.validateWeek),
    checkWeek: counted(real.checkWeek),
    checkFreshness: counted(real.checkFreshness),
  };
});
class CountedMap<V> extends Map<Id, V> {
  override get(id: Id): V | undefined {
    work.lookups++;
    return super.get(id);
  }
}
const counted = { recipes: new CountedMap(recipes), ingredients: new CountedMap(ingredients) };
vi.mock('./stock.ts', async (original) => {
  const real = await original<typeof import('./stock.ts')>();
  const allocate: typeof real.allocate = (...args) => (work.allocations++, real.allocate(...args));
  return { ...real, allocate };
});

const A = 'person-a';
const B = 'person-b';
const at = (personId: Id, n: number, slot: Slot) => mealKey({ personId, date: dayAt(n), slot });
const mealIn = (plan: WeekPlan, key: string) => plan.meals.find((meal) => mealKey(meal) === key);
const errors = (problems: readonly Problem[]) => problems.filter(({ severity }) => severity === 'error');
const codes = (problems: readonly Problem[]) => problems.map(({ code }) => code);
const share = (plan: WeekPlan, batchId: Id) =>
  [...plan.meals.filter((meal) => meal.batchId === batchId)].reduce(
    (sum, meal) => sum + (meal.share ?? 0),
    0,
  );
const sumBy = <T extends { grams: number }>(rows: readonly T[], keyOf: (row: T) => string) => {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(keyOf(row), (sums.get(keyOf(row)) ?? 0) + row.grams);
  return sums;
};
const allocation = (plan: WeekPlan, { stock, today, open, freezerGrams }: EatOutContext) =>
  allocate(plan, stock, recipes, ingredients, today, { open, freezerGrams });
/** Calories from the dishes at home, counted without the solver. */
const kcalAtHome = (plan: WeekPlan, personId: Id, n: number) =>
  plan.meals
    .filter((meal) => meal.personId === personId && meal.date === dayAt(n) && meal.kind === 'batch')
    .reduce((sum, meal) => {
      const batch = plan.batches.find((one) => one.id === meal.batchId)!;
      return sum + nutrition(recipes.get(batch.recipeId)!, batch.scale, ingredients).kcal * meal.share!;
    }, 0);
const dinnerOf = (plan: WeekPlan, personId: Id, n: number) => {
  const { batchId } = mealIn(plan, at(personId, n, 'dinner'))!;
  return plan.batches.find((batch) => batch.id === batchId)!;
};

interface Case extends Running {
  seed: number;
  n: number;
  who: Id[];
  slots: Slot[];
  as: 'eatenOut' | 'skipped';
  kcal: Record<string, number>;
  options: EatOutOption[];
  work: Work;
}
/** Any meal out: tonight or later, before or after shopping, one or both, one meal or the whole day. */
function anyCase(seed: number): Case {
  const random = rng(seed * 101);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const n = Math.floor(random() * 7);
  const isToday = random() < 0.5;
  const today = dayAt(isToday ? n : Math.max(-1, n - 1 - Math.floor(random() * 3)));
  const hasCooked = isToday && random() < 0.3;
  const bought = random() < 0.7;
  const guests =
    random() < 0.3
      ? [{ date: dayAt(n), slot: 'dinner' as const, batchId: '', servings: 1 + (seed % 3) }]
      : [];
  const who = pick([[A], [B], [A, B], [A, B]]);
  const slots = pick<Slot[]>([['dinner'], ['dinner'], ['lunch'], [...SLOTS]]);
  const as = random() < 0.8 ? 'eatenOut' : 'skipped';
  const kcal: Record<string, number> = {};
  if (random() < 0.6)
    for (const id of who)
      for (const slot of slots)
        kcal[at(id, n, slot)] = Math.round(300 + (slots.length > 1 ? 500 : 900) * random());
  const running = runningWeek(
    1 + (seed % 50),
    today,
    bought,
    { guests },
    (batch) => hasCooked && batch.cookDate === today,
  );
  Object.assign(work, NO_WORK);
  const { options } = eatOut(running.plan, who, dayAt(n), slots, as, kcal, { ...running.ctx, ...counted });
  return { ...running, seed, n, who, slots, as, kcal, options, work: { ...work } };
}

/** A week whose dinner of the fourth day is eaten again later. */
const OPEN_SEED = 1;

describe('any meal out', () => {
  const cases = Array.from({ length: runs(500) }, (_, at) => anyCase(at + 1));
  const each = (check: (one: Case, option: EatOutOption, name: string) => void) => {
    for (const one of cases)
      for (const option of one.options) check(one, option, `case ${one.seed} ${option.move}`);
  };

  it('always has an option, one for each move, and the best is without errors', () => {
    let clean = 0;
    for (const { options, seed } of cases) {
      expect(options.length, `case ${seed}`).toBeGreaterThan(0);
      expect(new Set(options.map(({ move }) => move)).size).toBe(options.length);
      const counts = options.map(({ problems }) => errors(problems).length);
      expect(counts[0]).toBe(Math.min(...counts));
      if (counts[0] === 0) clean++;
    }
    expect(clean / cases.length).toBeGreaterThanOrEqual(0.99);
    const moves = new Set(cases.flatMap(({ options }) => options.map(({ move }) => move)));
    expect([...moves].sort()).toEqual(['drop', 'freeze', 'later', 'smaller']);
  });

  it('marks exactly these meals, and leaves none out', () => {
    each(({ plan, who, n, slots, as, kcal }, option, name) => {
      expect(option.plan.meals.map(mealKey).sort(), name).toEqual(plan.meals.map(mealKey).sort());
      for (const meal of option.plan.meals) {
        const isOut = who.includes(meal.personId) && meal.date === dayAt(n) && slots.includes(meal.slot);
        expect(meal.kind, name).toBe(isOut ? as : 'batch');
        if (isOut) expect(meal.kcalAssumed, name).toBe(as === 'eatenOut' ? kcal[mealKey(meal)] : undefined);
      }
    });
  });

  it('never changes what has been eaten or cooked', () => {
    each(({ plan, ctx, n, slots }, option, name) => {
      const first = Math.min(...slots.map((slot) => SLOTS.indexOf(slot)));
      for (const meal of plan.meals) {
        // Whoever changes a later day has not said how far today has come, so today stays.
        const isEarlier = dayAt(n) !== ctx.today || SLOTS.indexOf(meal.slot) < first;
        if (!(meal.date < ctx.today || (meal.date === ctx.today && isEarlier))) continue;
        expect(mealIn(option.plan, mealKey(meal)), name).toEqual(meal);
        const batch = plan.batches.find(({ id }) => id === meal.batchId)!;
        expect(
          option.plan.batches.find(({ id }) => id === batch.id),
          name,
        ).toEqual(batch);
      }
      for (const batch of plan.batches.filter(({ cooked }) => cooked))
        expect(
          option.plan.batches.find(({ id }) => id === batch.id),
          name,
        ).toEqual(batch);
    });
  });

  it('gives sound pots and portions', () => {
    each(({ ctx }, option, name) => {
      const { plan } = option;
      for (const batch of plan.batches) {
        expect(batch.scale, name).toBeGreaterThan(0);
        const servings = plan.guests.filter((guest) => guest.batchId === batch.id);
        const used =
          share(plan, batch.id) + servings.reduce((sum, one) => sum + one.servings / 2 / batch.scale, 0);
        expect(used, name).toBeLessThanOrEqual(1 + 1e-6);
        if (batch.cooked) continue;
        expect(
          plan.meals.some((meal) => meal.batchId === batch.id && meal.date === batch.cookDate),
          name,
        ).toBe(true);
        for (const { grams } of itemsForBatch(plan, batch.id, recipes, ingredients))
          expect(Number.isFinite(grams), name).toBe(true);
        for (const meal of plan.meals.filter((one) => one.batchId === batch.id && one.date > ctx.today)) {
          const kcal = nutrition(recipes.get(batch.recipeId)!, batch.scale, ingredients).kcal * meal.share!;
          expect(kcal, name).toBeGreaterThan(0);
        }
      }
      for (const guest of plan.guests)
        expect(
          plan.batches.some(({ id }) => id === guest.batchId),
          name,
        ).toBe(true);
    });
  });

  it('leaves no person short on another day', () => {
    each(({ ctx, n, options }, option, name) => {
      if (option !== options[0]) return;
      for (const person of ctx.people)
        for (let day = 0; day < 7; day++) {
          if (day === n || dayAt(day) <= ctx.today) continue;
          const kcal = kcalAtHome(option.plan, person.id, day);
          const told = option.problems.some(
            (one) => one.date === dayAt(day) && one.personId === person.id && one.code.startsWith('day'),
          );
          if (told) continue;
          expect(kcal, name).toBeGreaterThanOrEqual(person.dailyKcal * (1 - DAY_TOLERANCE) - 1);
          expect(kcal, name).toBeLessThanOrEqual(person.dailyKcal * (1 + DAY_TOLERANCE) + 1);
        }
    });
  });

  it('forgets no food, and counts by food, not by pack', { timeout: 60_000 }, () => {
    let named = 0;
    let frozen = 0;
    each(({ plan, ctx }, option, name) => {
      const freeOf = (week: WeekPlan) =>
        sumBy(allocation(week, ctx).free, ({ ingredientId }) => ingredientId);
      const before = freeOf(plan);
      const after = freeOf(option.plan);
      const told = [...(option.unused ?? []), ...(option.freeze ?? [])];
      const lots = new Map(ctx.stock.map((item) => [item.id, item]));
      const byFood = sumBy(told, ({ stockId }) => lots.get(stockId)!.ingredientId);
      for (const id of new Set([...before.keys(), ...after.keys(), ...byFood.keys()])) {
        const more = Math.max(0, (after.get(id) ?? 0) - (before.get(id) ?? 0));
        // Up to 1 g per pack is not worth a word.
        const packs = ctx.stock.filter((item) => item.ingredientId === id).length;
        expect(byFood.get(id) ?? 0, `${name} ${id}`).toBeLessThanOrEqual(more + 1e-6);
        expect(byFood.get(id) ?? 0, `${name} ${id}`).toBeGreaterThanOrEqual(more - packs);
      }
      for (const [id, grams] of sumBy(told, ({ stockId }) => stockId))
        expect(grams, name).toBeLessThanOrEqual(lots.get(id)!.grams + 1e-6);
      named += option.unused?.length ?? 0;
      frozen += option.freeze?.length ?? 0;
      if (option.move !== 'freeze') expect(option.freeze, name).toBeUndefined();
      for (const { stockId } of option.freeze ?? [])
        expect(ingredients.get(lots.get(stockId)!.ingredientId)!.keepsDays.frozen).toBeGreaterThan(0);
    });
    expect(named).toBeGreaterThan(cases.length / 5);
    expect(frozen).toBeGreaterThan(cases.length / 100);
  });

  it('names every cooked portion that nobody eats any more', () => {
    let spare = 0;
    each(({ plan }, option, name) => {
      const left = (week: WeekPlan, id: Id, scale: number) =>
        share(week, id) +
        week.guests
          .filter((one) => one.batchId === id)
          .reduce((sum, one) => sum + one.servings / 2 / scale, 0);
      for (const { id, scale, cooked } of plan.batches) {
        const lost = left(plan, id, scale) - left(option.plan, id, scale);
        const portion = option.portions?.find(({ batchId }) => batchId === id);
        if (!cooked || lost < 0.02) continue;
        spare++;
        expect(portion?.grams, `${name} ${id}`).toBeGreaterThan(0);
      }
    });
    expect(spare).toBeGreaterThan(cases.length / 10);
  });

  it('never fills the freezer beyond its room', { timeout: 60_000 }, () => {
    let frozen = 0;
    for (const { plan, ctx, who, n, slots, as, kcal, seed } of cases.slice(0, runs(100)))
      for (const freezerGrams of [300, 700]) {
        const small = { ...ctx, freezerGrams };
        for (const option of eatOut(plan, who, dayAt(n), slots, as, kcal, small).options) {
          const lots = new Map(ctx.stock.map((item) => [item.id, item]));
          const rows = [
            ...(option.freeze ?? []).map((one) => ({
              ...one,
              ingredientId: lots.get(one.stockId)!.ingredientId,
            })),
            ...allocation(option.plan, small).uses.filter((use) => use.freeze),
          ];
          const portions = (option.portions ?? []).filter((one) => one.freeze);
          if (!option.freeze && portions.length === 0) continue;
          frozen++;
          const room = rows.reduce(
            (sum, one) => sum + freezerSpace(ingredients.get(one.ingredientId)!, one.grams),
            0,
          );
          const space = portions.reduce((sum, one) => sum + one.grams, room);
          expect(space, `case ${seed} ${option.move}`).toBeLessThanOrEqual(freezerGrams + 1e-6);
        }
      }
    expect(frozen).toBeGreaterThan(runs(100) / 10);
  });

  it('changes four meals more only to save at least 100 g', () => {
    // In these another option wastes up to 63 g more and leaves 6 to 8 more meals as they were.
    const close = [142, 171, 229, 269].map(anyCase);
    for (const { options } of close) expect(options[0]!.move).toBe('smaller');
    for (const { plan, ctx, who, n, slots, options, seed } of [...close, ...cases]) {
      const measure = ({ plan: next, unused = [], portions = [], problems }: EatOutOption) => {
        const dish = (week: WeekPlan, key: string) => {
          const id = mealIn(week, key)?.batchId;
          return week.batches.find((batch) => batch.id === id)?.recipeId;
        };
        const outs = new Set(who.flatMap((id) => slots.map((slot) => at(id, n, slot))));
        const keys = plan.meals.map(mealKey).filter((key) => !outs.has(key));
        let grams = 0;
        for (const one of unused) if (one.useBy && one.useBy < dayAt(8)) grams += one.grams;
        for (const one of portions) if (!one.freeze) grams += one.grams;
        const had = sumBy(
          allocation(plan, ctx).needs.filter((need) => !need.refill),
          (need) => need.ingredientId!,
        );
        if (ctx.bought)
          for (const need of allocation(next, ctx).needs)
            if (!need.refill) grams += Math.max(0, need.grams - (had.get(need.ingredientId!) ?? 0));
        return {
          grams,
          changed: keys.filter((key) => dish(plan, key) !== dish(next, key)).length,
          off: codes(problems).filter((code) => code.startsWith('week')).length,
          errors: errors(problems).length,
        };
      };
      const [first, ...others] = options.map(measure);
      for (const other of others) {
        if (other.errors !== first!.errors || other.off !== first!.off) continue;
        if (first!.changed - other.changed < 4) continue;
        expect(other.grams - first!.grams, `case ${seed}`).toBeGreaterThanOrEqual(100);
      }
    }
  });

  it('gives the same answer again and changes nothing it was given', { timeout: 60_000 }, () => {
    for (const { plan, ctx, who, n, slots, as, kcal, options } of cases.slice(0, runs(60))) {
      const text = () => JSON.stringify([plan, who, slots, kcal, { ...ctx, recipes: 0, ingredients: 0 }]);
      const old = text();
      expect(eatOut(plan, who, dayAt(n), slots, as, kcal, ctx).options).toEqual(options);
      // So "Eat at home after all" only has to bring back the plan of before.
      expect(text()).toBe(old);
    }
  });

  // Counted instead of timed, so that a busy computer changes nothing: what takes the time is
  // portioning a week, looking at every dish again, and sharing out the stock.
  it.skipIf(isSmall)('is quick', () => {
    const most = (key: keyof Work) => {
      const all = cases.map((one) => one.work[key]).sort((a, b) => a - b);
      return { usual: all[Math.floor(all.length * 0.95)]!, ever: all.at(-1)! };
    };
    const limits = {
      solves: { usual: 12, ever: 20 },
      kitchens: { usual: 10, ever: 15 },
      allocations: { usual: 21, ever: 30 },
      checks: { usual: 30, ever: 42 },
      lookups: { usual: 210_000, ever: 290_000 },
    };
    for (const key of Object.keys(limits) as (keyof Work)[]) {
      expect(most(key).usual, key).toBeGreaterThan(0);
      expect(most(key).usual, key).toBeLessThanOrEqual(limits[key].usual);
      expect(most(key).ever, key).toBeLessThanOrEqual(limits[key].ever);
    }
  });
});

describe('tonight', () => {
  it('counts what was entered, and says honestly that the day is over the target', () => {
    for (let seed = 1; seed <= runs(20); seed++) {
      const n = seed % 6;
      const { plan, ctx } = runningWeek(seed, dayAt(n), true);
      const { options } = eatOut(
        plan,
        [A],
        dayAt(n),
        ['dinner'],
        'eatenOut',
        { [at(A, n, 'dinner')]: 1900 },
        ctx,
      );
      const [best] = options;
      const told = best!.problems.find(({ code, personId }) => code === 'dayOver' && personId === A);
      expect(told).toMatchObject({ severity: 'warning', date: dayAt(n) });
      expect(told!.actual).toBeCloseTo(kcalAtHome(plan, A, n) - dinnerKcal(plan, n) + 1900, 3);
      expect(errors(best!.problems)).toEqual([]);
      // The other person eats at home as planned.
      expect(mealIn(best!.plan, at(B, n, 'dinner'))!.kind).toBe('batch');
      expect(best!.problems.filter(({ code, personId }) => code === 'dayOver' && personId === B)).toEqual([]);
    }
  });
  const dinnerKcal = (plan: WeekPlan, n: number) => {
    const batch = dinnerOf(plan, A, n);
    const { kcal } = nutrition(recipes.get(batch.recipeId)!, batch.scale, ingredients);
    return kcal * mealIn(plan, at(A, n, 'dinner'))!.share!;
  };

  it('makes room beforehand on a later day, down to the smallest portions and no further', () => {
    let less = 0;
    for (let seed = 1; seed <= runs(20); seed++) {
      const { plan, ctx } = runningWeek(seed, dayAt(1), true);
      const go = (kcal: number) =>
        eatOut(plan, [A], dayAt(3), ['dinner'], 'eatenOut', { [at(A, 3, 'dinner')]: kcal }, ctx).options[0]!;
      const usual = go(600);
      const large = go(1500);
      expect(errors(large.problems)).toEqual([]);
      if (kcalAtHome(large.plan, A, 3) < kcalAtHome(usual.plan, A, 3) - 50) less++;
      for (const slot of ['breakfast', 'lunch', 'snack'] as const) {
        const meal = mealIn(large.plan, at(A, 3, slot))!;
        const batch = large.plan.batches.find(({ id }) => id === meal.batchId)!;
        expect(2 * batch.scale * meal.share!).toBeGreaterThanOrEqual(PORTION[slot].min - 1e-3);
      }
    }
    expect(less).toBeGreaterThan(runs(20) * 0.7);
  });
});

describe('a dish that is already cooked', () => {
  const cookedTonight = (seed: number, n: number, more = {}) =>
    runningWeek(seed, dayAt(n), true, more, (batch) => batch.cookDate === dayAt(n));

  it('is eaten later, frozen or left over, and the pot stays as it is', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= runs(40); seed++) {
      const n = seed % 5;
      const { plan, ctx } = cookedTonight(seed, n);
      const pot = dinnerOf(plan, B, n);
      const recipe = recipes.get(pot.recipeId)!;
      const { options } = eatOut(plan, [B], dayAt(n), ['dinner'], 'eatenOut', {}, ctx);
      expect(options.map(({ move }) => move)).toContain('drop');
      for (const option of options) {
        seen.add(option.move!);
        expect(option.move).not.toBe('smaller');
        expect(option.plan.batches).toContainEqual(pot);
        const later = option.plan.meals.filter((meal) => meal.batchId === pot.id && meal.personId === B);
        const had = plan.meals.filter((meal) => meal.batchId === pot.id && meal.personId === B);
        expect(later).toHaveLength(had.length - (option.move === 'later' ? 0 : 1));
        if (option.move === 'freeze') expect(recipe.leftovers.freezable).toBe(true);
      }
    }
    expect([...seen].sort()).toEqual(['drop', 'freeze', 'later']);
  });

  it('is not eaten twice on one day', () => {
    let seen = 0;
    for (let seed = 1; seed <= runs(40); seed++) {
      const n = seed % 5;
      const { plan, ctx } = cookedTonight(seed, n);
      // The pot is planned for tomorrow's lunch; then it must not become tomorrow's dinner as well.
      const pot = dinnerOf(plan, B, n);
      const lunch = at(B, n + 1, 'lunch');
      if (dinnerOf(plan, B, n + 1).id === pot.id) continue;
      const meals = plan.meals.map((meal) =>
        mealKey(meal) === lunch ? { ...meal, batchId: pot.id, share: 0.1, without: undefined } : meal,
      );
      const out = {
        who: [B],
        date: dayAt(n),
        slots: ['dinner' as const],
        as: 'eatenOut' as const,
        kcalAssumed: {},
      };
      for (const variant of movesFor(look({ ...plan, meals }, out, ctx), true)) {
        const days = variant.meals
          .filter((meal) => meal.batchId === pot.id && meal.personId === B)
          .map(({ date }) => date);
        expect(new Set(days).size, `seed ${seed} ${variant.move}`).toBe(days.length);
        if (days.includes(dayAt(n + 1))) seen++;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('is replaced for the one whose food it no longer is, and only for that one', () => {
    let count = 0;
    for (let seed = 1; seed <= runs(40); seed++) {
      const n = seed % 5;
      const { plan, ctx } = cookedTonight(seed, n);
      const pot = dinnerOf(plan, B, n);
      const [label] = recipeLabels(recipes.get(pot.recipeId)!, ingredients);
      if (!label || !mealIn(plan, at(A, n, 'dinner'))!.batchId || dinnerOf(plan, A, n).id !== pot.id)
        continue;
      count++;
      const people = couple({}, { excludedLabels: [label] });
      for (const option of eatOut(plan, [A], dayAt(n + 1), ['lunch'], 'eatenOut', {}, { ...ctx, people })
        .options) {
        const toCome = option.problems.filter(({ date }) => date! >= ctx.today);
        expect(codes(toCome), `seed ${seed}`).not.toContain('excluded');
        const instead = mealIn(option.plan, at(B, n, 'dinner'));
        expect(instead?.batchId).toBeDefined();
        expect(instead!.batchId).not.toBe(pot.id);
        expect(mealIn(option.plan, at(A, n, 'dinner'))).toEqual(mealIn(plan, at(A, n, 'dinner')));
        expect(option.portions?.map(({ batchId }) => batchId)).toContain(pot.id);
      }
    }
    expect(count).toBeGreaterThan(0);
  });

  it('is not frozen when the freezer is full', () => {
    for (let seed = 1; seed <= runs(20); seed++) {
      const { plan, ctx } = cookedTonight(seed, seed % 5);
      const { options } = eatOut(
        plan,
        [A, B],
        dayAt(seed % 5),
        ['dinner'],
        'eatenOut',
        {},
        { ...ctx, freezerGrams: 0 },
      );
      expect(options.map(({ move }) => move)).not.toContain('freeze');
    }
  });
});

describe('guests', () => {
  const withGuests = (seed: number) =>
    runningWeek(seed, dayAt(1), true, {
      guests: [{ date: dayAt(3), slot: 'dinner', batchId: '', servings: 2 }],
    });

  it('stay with the one who eats at home, with enough food', () => {
    for (let seed = 1; seed <= runs(20); seed++) {
      const { plan, ctx } = withGuests(seed);
      const { options } = eatOut(plan, [A], dayAt(3), ['dinner'], 'eatenOut', {}, ctx);
      expect(errors(options[0]!.problems)).toEqual([]);
      const { batchId } = mealIn(options[0]!.plan, at(B, 3, 'dinner'))!;
      expect(options[0]!.plan.guests).toEqual([{ date: dayAt(3), slot: 'dinner', batchId, servings: 2 }]);
    }
  });
  it('do not eat here when nobody is at home', () => {
    for (let seed = 1; seed <= runs(20); seed++) {
      const { plan, ctx } = withGuests(seed);
      for (const option of eatOut(plan, [A, B], dayAt(3), ['dinner'], 'eatenOut', {}, ctx).options)
        expect(option.plan.guests).toEqual([]);
    }
  });
});

describe('food at home', () => {
  it('leaves the other week its rice: of 500 g with 300 g reserved, 200 g are free', () => {
    const rice = [...ingredients.values()].find(
      (food) =>
        food.keepsDays.closed > 300 &&
        [...recipes.values()].some(({ items }) =>
          items.some((row) => row.ingredientId === food.id && row.grams >= 80),
        ),
    )!;
    const dish = [...recipes.values()].find(({ items }) =>
      items.some((row) => row.ingredientId === rice.id && row.grams >= 80),
    )!;
    const { grams } = dish.items.find((row) => row.ingredientId === rice.id)!;
    const { plan, ctx } = runningWeek(3, dayAt(1), true);
    const lot: StockItem = { ...ctx.stock[0]!, id: 'rice', ingredientId: rice.id, grams: 500, useBy: null };
    const other: WeekPlan = {
      ...plan,
      id: 'other',
      weekStart: dayAt(-7),
      shoppingDay: dayAt(-8),
      batches: [
        { id: 'other-dish', recipeId: dish.id, scale: (300 * rice.edibleShare) / grams, cookDate: dayAt(1) },
      ],
      meals: [
        { personId: A, date: dayAt(1), slot: 'dinner', kind: 'batch', batchId: 'other-dish', share: 1 },
      ],
      guests: [],
    };
    const stock = [...ctx.stock.filter((item) => item.ingredientId !== rice.id), lot];
    const next: EatOutContext = { ...ctx, stock, open: [other] };
    for (const option of eatOut(plan, [A, B], dayAt(3), ['dinner'], 'eatenOut', {}, next).options) {
      const { uses, free } = allocation(option.plan, next);
      const used = uses.filter((use) => use.stockId === 'rice').reduce((sum, use) => sum + use.grams, 0);
      const rest = free.find((item) => item.id === 'rice')?.grams ?? 0;
      expect(used + rest).toBeCloseTo(200, 3);
      expect(option.unused?.find((one) => one.stockId === 'rice')?.grams ?? 0).toBeLessThanOrEqual(200);
    }
  });

  it('is not bought again for a dish that moves to another day', { timeout: 60_000 }, () => {
    let moved = 0;
    for (let seed = 1; seed <= runs(60); seed++) {
      const { plan, ctx } = runningWeek(seed, dayAt(1), true);
      const dish = dinnerOf(plan, A, 3);
      const { options } = eatOut(plan, [A, B], dayAt(3), ['dinner'], 'eatenOut', {}, ctx);
      const later = options.find(({ move }) => move === 'later');
      if (!later) continue;
      moved++;
      const pot = later.plan.batches.find(({ id }) => id === dish.id)!;
      expect(pot.recipeId).toBe(dish.recipeId);
      expect(pot.cookDate > dish.cookDate).toBe(true);
      const { needs } = allocation(later.plan, ctx);
      for (const { ingredientId } of recipes.get(dish.recipeId)!.items) {
        const need = needs.find((one) => one.ingredientId === ingredientId && !one.refill);
        const had = allocation(plan, ctx).needs.find((one) => one.ingredientId === ingredientId);
        if (ingredients.get(ingredientId)!.keepsDays.closed < 14) continue;
        const usedElsewhere = later.plan.batches.some(
          (batch) =>
            batch.id !== dish.id &&
            recipes.get(batch.recipeId)!.items.some((row) => row.ingredientId === ingredientId),
        );
        if (!usedElsewhere && pot.scale <= dish.scale)
          expect(need?.grams ?? 0, `seed ${seed} ${ingredientId}`).toBeLessThanOrEqual((had?.grams ?? 0) + 1);
      }
    }
    expect(moved).toBeGreaterThan(runs(60) / 10);
  });
});

describe('when nothing fits', () => {
  it('leaves a meal open and says so', () => {
    const { plan, ctx } = runningWeek(OPEN_SEED, dayAt(1), false);
    const pot = dinnerOf(plan, A, 3);
    const lunches = plan.meals.filter((meal) => meal.batchId === pot.id && meal.date > dayAt(3)).map(mealKey);
    expect(lunches.length).toBeGreaterThan(0);
    // Every dish of the plan stays, but there is no other one to choose.
    const none = new Map([...recipes].map(([id, recipe]) => [id, { ...recipe, retired: true as const }]));
    const { options } = eatOut(plan, [A, B], dayAt(3), ['dinner'], 'skipped', {}, { ...ctx, recipes: none });
    const drop = options.find(({ move }) => move === 'drop')!;
    const open = plan.meals.map(mealKey).filter((key) => !mealIn(drop.plan, key));
    expect(open.sort()).toEqual(lunches.sort());
    const told = errors(drop.problems).filter(({ code }) => code === 'missingMeal');
    expect(told.map(({ personId, date, slot }) => `${personId}|${date}|${slot}`).sort()).toEqual(open);
    // Whatever keeps all meals is better.
    expect(errors(options[0]!.problems).length).toBeLessThanOrEqual(errors(drop.problems).length);
  });

  it('a day without any meal is no part of the week', () => {
    const { plan, ctx } = runningWeek(6, dayAt(1), true);
    const [best] = eatOut(plan, [A], dayAt(3), [...SLOTS], 'skipped', {}, ctx).options;
    expect(best!.problems.filter((one) => one.date === dayAt(3) && one.personId === A)).toEqual([]);
    expect(errors(best!.problems)).toEqual([]);
  });

  it('names no move when only the estimate of a meal out is new', () => {
    for (let seed = 1; seed <= runs(20); seed++) {
      const { plan, ctx } = runningWeek(seed, dayAt(1), true);
      const go = (week: WeekPlan, kcal: number) =>
        eatOut(week, [A], dayAt(3), ['dinner'], 'eatenOut', { [at(A, 3, 'dinner')]: kcal }, ctx).options;
      const first = go(plan, 600)[0]!;
      expect(first.move).toBeDefined();
      const again = go(first.plan, 1100);
      expect(again).toHaveLength(1);
      expect(again[0]).not.toHaveProperty('move');
      expect(mealIn(again[0]!.plan, at(A, 3, 'dinner'))!.kcalAssumed).toBe(1100);
    }
  });

  it('nobody, or nobody known: the plan as it was', () => {
    const { plan, ctx } = runningWeek(7, dayAt(1), true);
    for (const who of [[], ['nobody']]) {
      const { options } = eatOut(plan, who, dayAt(3), ['dinner'], 'eatenOut', {}, ctx);
      expect(options).toHaveLength(1);
      expect(options[0]!.plan).toEqual(plan);
    }
  });
});

it('serves nobody what they do not eat, also after a new dislike', () => {
  for (let seed = 1; seed <= runs(30); seed++) {
    const people = couple({ excludedLabels: ['pork'] }, { excludedLabels: ['nuts'] });
    const { plan, ctx } = runningWeek(seed, dayAt(1), true, { people });
    const input = weekInput(seed, people, { recipes, ingredients });
    expect('plan' in buildWeek(input)).toBe(true);
    for (const { problems } of eatOut(plan, [A, B], dayAt(2), ['dinner'], 'eatenOut', {}, ctx).options)
      expect(codes(errors(problems))).not.toContain('excluded');
  }
});
