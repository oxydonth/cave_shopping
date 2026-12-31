// The list lasts: buy exactly what it says, freeze what is marked, cook day by day.
// What a dish needs is worked out here from the recipe, not with the code under test.
import { describe, expect, it } from 'vitest';
import { addDays, diffDays } from '../domain/dates.ts';
import { rng } from '../domain/random.ts';
import type { DateStr, Id, Ingredient, StockItem, WeekPlan } from '../domain/types.ts';
import { toPacks } from './packs.ts';
import { setPortions } from './portions.ts';
import { allocate, stockAfterCooking, stockAfterShopping } from './stock.ts';
import { validateWeek, type ValidateOptions } from './validate.ts';
import { batch, day, dish, food, meal, recipeMap, week } from './test/mini.ts';
import { poolIngredients, poolRecipes } from './test/pool.ts';
import { randomWeek, runs, type RandomOptions } from './test/random-week.ts';

const foods = [...poolIngredients.values()];

/** Bought grams per ingredient, for weeks in which nobody goes without an item. */
function wanted(plan: WeekPlan, batchId: Id): Map<Id, number> {
  const { recipeId, scale } = plan.batches.find((one) => one.id === batchId)!;
  const result = new Map<Id, number>();
  for (const { ingredientId, grams } of poolRecipes.get(recipeId)!.items) {
    const { gramsPerPiece, pieceStep, edibleShare } = poolIngredients.get(ingredientId)!;
    const exact = (grams * scale) / edibleShare;
    const step = pieceStep ? pieceStep * gramsPerPiece! : 0;
    const bought = step ? Math.max(1, Math.round(exact / step)) * step : exact;
    result.set(ingredientId, (result.get(ingredientId) ?? 0) + bought);
  }
  return result;
}
/** Ids say nothing about the order of buying: in the app they are derived from other things. */
const nextId = (() => {
  const random = rng(77);
  let n = 0;
  return () => `${Math.floor(random() * 1e9).toString(36)}-${n++}`;
})();
const isLoose = ({ packs }: Ingredient) => packs.length === 0 || packs[0]!.label === 'lose';
/** Room in the freezer, after the table in the plan. */
const roomOf = ({ id, aisle, labels }: Ingredient, grams: number) => {
  if (aisle === 'bakery' || /^(parsley|coriander-leaf|dill|mint|chives|basil)$/.test(id)) return 3 * grams;
  return aisle === 'frozen' && !labels.includes('fish') && !labels.includes('meat') ? 1.5 * grams : grams;
};
const gramsOf = (stock: StockItem[], id: Id) =>
  stock.reduce((sum, item) => sum + (item.ingredientId === id ? item.grams : 0), 0);

function randomStock(random: () => number): StockItem[] {
  return Array.from({ length: 12 }, (): StockItem => {
    const { id, keepsDays, aisle, packs } = foods[Math.floor(random() * foods.length)]!;
    const opened = random() < 0.4;
    const inFreezer = aisle === 'frozen' || (keepsDays.frozen !== undefined && random() < 0.3);
    const lasts = inFreezer ? (keepsDays.frozen ?? 90) : opened ? keepsDays.opened : keepsDays.closed;
    return {
      id: nextId(),
      ingredientId: id,
      grams: Math.ceil((packs[0]?.grams ?? 200) * random()),
      opened,
      useBy: addDays(day(-1), Math.floor(random() * (lasts + 1))),
      place: inFreezer ? 'freezer' : 'fridge',
      level: 'exact',
    };
  });
}

/** Buys exactly the list and freezes what is marked, which opens the packs, but never beyond the limit. */
function shop(
  plan: WeekPlan,
  atHome: StockItem[],
  today: DateStr,
  open: WeekPlan[],
  freezerGrams = Infinity,
): StockItem[] {
  const opts = { freezerGrams, open };
  const { needs } = allocate(plan, atHome, poolRecipes, poolIngredients, today, opts);
  const { items } = toPacks(
    needs.filter((need) => !need.refill),
    (id) => poolIngredients.get(id)!.packs,
    { ingredients: poolIngredients, shoppingDay: today },
  );
  const bought = stockAfterShopping(items, atHome, poolIngredients, today);
  const stock = bought.map((item) => ({ ...item, id: nextId() }));
  let room = freezerGrams;
  for (const { ingredientId, packs } of items) {
    const ingredient = poolIngredients.get(ingredientId!)!;
    if (ingredient.aisle === 'frozen')
      room -= roomOf(
        ingredient,
        packs.reduce((sum, pack) => sum + pack.grams * pack.count, 0),
      );
  }
  const left = { ...opts, freezerGrams: Math.max(0, room) };
  allocate(plan, stock, poolRecipes, poolIngredients, today, left).uses.forEach((use) => {
    if (!use.freeze) return;
    const from = stock.find((item) => item.id === use.stockId)!;
    const ingredient = poolIngredients.get(use.ingredientId)!;
    from.grams -= use.grams;
    if (!from.opened && !isLoose(ingredient)) {
      const until = addDays(today, ingredient.keepsDays.opened);
      Object.assign(from, { opened: true, useBy: until < from.useBy! ? until : from.useBy });
    }
    room -= roomOf(ingredient, use.grams);
    stock.push({
      ...from,
      id: nextId(),
      grams: use.grams,
      place: 'freezer',
      useBy: addDays(today, ingredient.keepsDays.frozen!),
    });
  });
  expect(room, `${plan.id}: room left in the freezer`).toBeGreaterThan(-1e-6);
  return stock.filter((item) => item.grams > 1e-6);
}

/** Cooks on the planned day with food that is still good, and counts what was really taken. */
function cook(plan: WeekPlan, batchId: Id, stock: StockItem[], open: WeekPlan[] = []) {
  const one = plan.batches.find((batch) => batch.id === batchId)!;
  const today = one.cookDate;
  const good = stock.filter((item) => item.useBy === null || item.useBy >= today);
  const after = stockAfterCooking(plan, batchId, good, poolRecipes, poolIngredients, today, { open });
  const missing: { id: Id; text: string }[] = [];
  for (const [id, grams] of wanted(plan, batchId)) {
    const used = gramsOf(good, id) - gramsOf(after, id);
    if (Math.abs(used - grams) > 1e-3) missing.push({ id, text: `${today} ${id}: ${used} of ${grams} g` });
  }
  one.cooked = true;
  return { stock: after, missing };
}

/** Sentences about everything that was missing. What is announced for later is bought on its day. */
function cookThrough(plan: WeekPlan, atHome: StockItem[], freezerGrams: number): string[] {
  const missing: string[] = [];
  const trip = plan.shoppingDay;
  const { later } = allocate(plan, atHome, poolRecipes, poolIngredients, trip, { freezerGrams });
  let stock = shop(plan, atHome, trip, [], freezerGrams);
  const done = new Set<number>();
  for (const one of [...plan.batches].sort((a, b) => (a.cookDate < b.cookDate ? -1 : 1))) {
    later.forEach((need, n) => {
      if (need.firstUse !== one.cookDate || done.has(n)) return;
      done.add(n);
      stock.push({
        id: `later-${n}`,
        ingredientId: need.ingredientId,
        grams: need.grams,
        opened: false,
        useBy: addDays(one.cookDate, poolIngredients.get(need.ingredientId)!.keepsDays.closed),
        place: 'fridge',
        level: 'exact',
      });
    });
    const result = cook(plan, one.id, stock);
    stock = result.stock;
    missing.push(...result.missing.map(({ text }) => text));
  }
  return missing;
}

/** The same week, seven days later. */
function nextWeek(plan: WeekPlan): WeekPlan {
  const later = (date: DateStr) => addDays(date, 7);
  return {
    ...plan,
    id: `${plan.id}-next`,
    weekStart: later(plan.weekStart),
    shoppingDay: later(plan.shoppingDay),
    batches: plan.batches.map((one) => ({ ...one, id: `next-${one.id}`, cookDate: later(one.cookDate) })),
    meals: plan.meals.map((one) => ({
      ...one,
      date: later(one.date),
      ...(one.batchId !== undefined && { batchId: `next-${one.batchId}` }),
    })),
    guests: plan.guests.map((one) => ({ ...one, date: later(one.date), batchId: `next-${one.batchId}` })),
  };
}

describe('buy the list and cook the week', () => {
  const weeks = (count: number, lasting?: RandomOptions['lasting']) =>
    Array.from({ length: count }, (_, n) => {
      const { people, plan } = randomWeek(n + 1, {
        guests: true,
        mealsOut: true,
        ...(lasting && { lasting }),
      });
      return { people, plan: setPortions(plan, people, poolRecipes, poolIngredients).plan };
    });
  /** Raw meat that cannot last or does not fit is refused by the validator; such weeks never get here. */
  const isRefused = (
    { plan, people }: ReturnType<typeof weeks>[number],
    freezerGrams: number,
    stock: StockItem[],
  ) =>
    validateWeek(plan, people, poolRecipes, poolIngredients, {
      open: [],
      today: plan.shoppingDay,
      freezerGrams,
      stock,
    }).some((problem) => ['notFresh', 'freezerFull'].includes(problem.code));

  it.each([
    [0, 0.5],
    [6000, 0.5],
    [Infinity, 0.5],
  ])('nothing is missing, %d g of room', { timeout: 60_000 }, (room, atLeast) => {
    const all = weeks(runs(300), room === 0 ? 'withoutFreezer' : 'withFreezer');
    const accepted = all.filter((one) => !isRefused(one, room, []));
    expect(accepted.length / all.length).toBeGreaterThan(atLeast);
    for (const { plan } of accepted) expect(cookThrough(plan, [], room), plan.id).toEqual([]);
  });

  it('nor with food at home', { timeout: 60_000 }, () => {
    const count = runs(300);
    const failed: string[] = [];
    let accepted = 0;
    weeks(count, 'withFreezer').forEach((one, n) => {
      const stock = randomStock(rng(n + 1));
      if (isRefused(one, 6000, stock)) return;
      accepted++;
      const missing = cookThrough(one.plan, stock, 6000);
      if (missing.length > 0) failed.push(`${one.plan.id}: ${missing.join('; ')}`);
    });
    expect(accepted / count).toBeGreaterThan(0.5);
    expect(failed).toEqual([]);
  });

  it.each([
    [6000, 0.2],
    [Infinity, 0.9],
  ])(
    'two weeks in a row: the second trip also brings the last dinner of the first, %d g of room',
    { timeout: 60_000 },
    (room, atLeast) => {
      const all = weeks(runs(150), 'withFreezer');
      const failed = new Set<string>();
      let accepted = 0;
      for (let n = 0; n + 1 < all.length; n++) {
        const first = structuredClone(all[n]!.plan);
        const second = nextWeek(all[n + 1]!.plan);
        const trip = first.shoppingDay;
        const isFine = (plan: WeekPlan, more: ValidateOptions) =>
          !validateWeek(plan, all[n]!.people, poolRecipes, poolIngredients, {
            freezerGrams: room,
            ...more,
          }).some(({ code }) => ['notFresh', 'freezerFull'].includes(code));
        if (
          !isFine(first, { open: [], today: trip }) ||
          !isFine(second, { open: [first], today: second.shoppingDay, stock: [] })
        )
          continue;
        accepted++;
        const announced = new Map([
          [first, allocate(first, [], poolRecipes, poolIngredients, trip, { freezerGrams: room }).later],
        ]);
        let stock = shop(first, [], trip, [], room);
        let hasShopped = false;
        const steps = [first, second].flatMap((plan) => plan.batches.map((one) => ({ plan, one })));
        const lastDay = addDays(first.weekStart, 6);
        const isLastDinner = ({ plan, one }: (typeof steps)[number]) =>
          plan === first &&
          one.cookDate === lastDay &&
          plan.meals.every((each) => each.batchId !== one.id || each.slot === 'dinner');
        const order = (step: (typeof steps)[number]) => step.one.cookDate + (isLastDinner(step) ? 'b' : 'a');
        for (const step of steps.sort((a, b) => (order(a) < order(b) ? -1 : 1))) {
          const { plan, one } = step;
          if (!hasShopped && (isLastDinner(step) || plan === second)) {
            announced.set(
              second,
              allocate(second, stock, poolRecipes, poolIngredients, lastDay, {
                open: [first],
                freezerGrams: room,
              }).later,
            );
            stock = shop(second, stock, lastDay, [first], room);
            hasShopped = true;
          }
          const open = plan === first ? (hasShopped ? [second] : []) : [first];
          const result = cook(plan, one.id, stock, open);
          stock = result.stock;
          for (const { id, text } of result.missing) {
            const isAnnounced = announced
              .get(plan)!
              .some((need) => need.ingredientId === id && need.firstUse === one.cookDate);
            // The food for the last dinner is announced too, but has been bought by now.
            if (isAnnounced && !isLastDinner(step)) continue;
            if (plan === first) expect.fail(`${plan.id}: ${text}`);
            failed.add(`${plan.id}: ${text}`);
          }
        }
      }
      expect(accepted / all.length).toBeGreaterThan(atLeast);
      expect([...failed]).toEqual([]);
    },
  );

  it('uses no item beyond its weight, and more stock never means buying more', { timeout: 60_000 }, () => {
    weeks(runs(200)).forEach(({ plan }, n) => {
      const stock = randomStock(rng(n + 5000));
      const before = structuredClone({ plan, stock });
      const all = allocate(plan, stock, poolRecipes, poolIngredients, plan.shoppingDay);
      expect({ plan, stock }).toEqual(before);
      for (const item of stock) {
        const used = all.uses
          .filter((use) => use.stockId === item.id)
          .reduce((sum, use) => sum + use.grams, 0);
        const free = all.free.find((one) => one.id === item.id)?.grams ?? 0;
        expect(used + free).toBeCloseTo(item.grams, 4);
      }
      const missing = (some: StockItem[]) => {
        const { needs } = allocate(plan, some, poolRecipes, poolIngredients, plan.shoppingDay);
        return new Map(
          needs.filter((need) => !need.refill).map((need) => [need.ingredientId, need.usedGrams!]),
        );
      };
      const [with12, with6] = [missing(stock), missing(stock.slice(0, 6))];
      for (const [id, grams] of with12) expect(grams).toBeLessThanOrEqual((with6.get(id) ?? 0) + 1e-6);
    });
  });
});

describe('small cases against every possible distribution', () => {
  const stew: Ingredient = food('stew-meat', 'meat', [100, 20], [3, 2, 60], [500]);
  const ingredients = new Map([[stew.id, stew]]);
  interface Unit {
    day: number;
    raw: boolean;
  }

  /** The least that can be short, by trying every pack for every gram. */
  function leastShort(units: Unit[], stock: StockItem[]): number {
    const left = stock.map((item) => item.grams);
    const eaten: number[][] = stock.map(() => []);
    let best = units.length;
    const place = (at: number, short: number): void => {
      if (short >= best) return;
      if (at === units.length) {
        best = short;
        return;
      }
      const { day: on, raw } = units[at]!;
      stock.forEach((item, n) => {
        if (left[n]! === 0) return;
        const cold = item.thawed || item.place === 'freezer';
        const days = [...eaten[n]!, on];
        const isGood = diffDays(day(0), item.useBy!) >= on;
        const lasts = (item.opened && item.place !== 'freezer') || Math.max(...days) - Math.min(...days) <= 2;
        left[n]!--;
        if (isGood && lasts && !(raw && cold)) {
          eaten[n]!.push(on);
          place(at + 1, short);
          eaten[n]!.pop();
        }
        if (!raw && !cold && on > 0 && item.useBy! >= day(0)) place(at + 1, short);
        left[n]!++;
      });
      place(at + 1, short + 1);
    };
    place(0, 0);
    return best;
  }

  it('leaves as little short as possible', { timeout: 60_000 }, () => {
    const random = rng(3);
    const upTo = (n: number) => Math.floor(random() * n);
    const count = runs(3000);
    let worse = 0;
    for (let n = 0; n < count; n++) {
      const cooked = Array.from({ length: 1 + upTo(3) }, () => ({
        day: upTo(6),
        raw: random() < 0.4,
        grams: 1 + upTo(2),
      }));
      const stock = Array.from({ length: upTo(4) }, (_, at): StockItem => {
        const thawed = random() < 0.4;
        return {
          id: `s${at}`,
          ingredientId: stew.id,
          grams: 1 + upTo(2),
          opened: random() < 0.3,
          useBy: day(upTo(7) - 1),
          place: random() < 0.15 ? 'freezer' : 'fridge',
          level: 'exact',
          ...(thawed && { thawed: true as const }),
        };
      });
      const recipes = recipeMap(
        ...cooked.map(({ raw, grams }, at) => dish(`d${at}`, ['lunch'], [[stew.id, grams, raw ? 'r' : '']])),
      );
      const plan = week(
        cooked.map((one, at) => batch(`b${at}`, `d${at}`, 1, one.day)),
        cooked.map((one, at) => meal('person-a', one.day, 'lunch', `b${at}`, 1)),
      );
      const { uses } = allocate(plan, stock, recipes, ingredients, day(0));
      const units = cooked.flatMap(({ grams, ...unit }) => Array.from({ length: grams }, () => unit));
      const short = units.length - uses.reduce((sum, use) => sum + use.grams, 0);
      const least = leastShort(units, stock);
      expect(short).toBeGreaterThan(least - 1e-6);
      if (short > least + 1e-6) worse++;
    }
    // Measured: 2 in 3,000. A little too much is bought then, never too little.
    expect(worse).toBeLessThanOrEqual(Math.ceil(count / 1000));
  });

  it('has enough for every dish after buying the list', { timeout: 60_000 }, () => {
    // Keeps 14 days closed and 4 opened, so all of the week can be bought at once.
    const curd = food('curd', 'dairy', [60, 4], [14, 4], [500, 1000]);
    const known = new Map([[curd.id, curd]]);
    const random = rng(11);
    const upTo = (n: number) => Math.floor(random() * n);
    for (let n = 0; n < runs(5000); n++) {
      const cooked = Array.from({ length: 2 + upTo(5) }, () => ({
        day: upTo(7),
        raw: random() < 0.5,
        grams: 20 + upTo(400),
      }));
      const stock = Array.from({ length: upTo(4) }, (_, at): StockItem => {
        const opened = random() < 0.5;
        return {
          id: `s${at}`,
          ingredientId: curd.id,
          grams: 20 + upTo(480),
          opened,
          useBy: day(upTo(opened ? 4 : 9)),
          place: random() < 0.2 ? 'freezer' : 'fridge',
          level: 'exact',
        };
      });
      const recipes = recipeMap(
        ...cooked.map(({ raw, grams }, at) => dish(`d${at}`, ['lunch'], [[curd.id, grams, raw ? 'r' : '']])),
      );
      const plan = week(
        cooked.map((one, at) => batch(`b${at}`, `d${at}`, 1, one.day)),
        cooked.map((one, at) => meal('person-a', one.day, 'lunch', `b${at}`, 1)),
      );
      const { needs } = allocate(plan, stock, recipes, known, plan.shoppingDay);
      const { items } = toPacks(needs, () => null, { ingredients: known, shoppingDay: plan.shoppingDay });
      const after = stockAfterShopping(items, stock, known, plan.shoppingDay);
      const { needs: still } = allocate(plan, after, recipes, known, plan.shoppingDay);
      expect(still, JSON.stringify({ cooked, stock })).toEqual([]);
    }
  });
});
