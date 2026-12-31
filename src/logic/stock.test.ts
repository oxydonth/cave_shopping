// privacy: sample-data
import { describe, expect, it } from 'vitest';
import type { Id, ListItem, Recipe, Slot, StockItem, WeekPlan } from '../domain/types.ts';
import { choosePacks } from './packs.ts';
import { allocate, needs, stockAfterCooking, stockAfterShopping } from './stock.ts';
import { FOODS, batch, day, dish, meal, recipeMap, stockItem, week, type Row } from './test/mini.ts';

type Cooked = [onDay: number, slot: Slot, rows: Row[]];
/** A week of one person; each meal is a dish of its own at scale 1, eaten whole. Ids: `b0`, `b1`, ... */
function weekOf(...cooked: Cooked[]): { plan: WeekPlan; recipes: ReadonlyMap<Id, Recipe> } {
  const dishes = cooked.map(([, slot, rows], n) => dish(`dish-${n}`, [slot], rows));
  return {
    plan: week(
      cooked.map(([onDay], n) => batch(`b${n}`, `dish-${n}`, 1, onDay)),
      cooked.map(([onDay, slot], n) => meal('person-a', onDay, slot, `b${n}`, 1)),
    ),
    recipes: recipeMap(...dishes),
  };
}
const onDays = (days: number[], slot: Slot, rows: Row[]) => days.map((n): Cooked => [n, slot, rows]);
const TRIP = day(-1);
const run = (cooked: Cooked[], stock: StockItem[] = [], freezerGrams?: number, today = TRIP) => {
  const { plan, recipes } = weekOf(...cooked);
  return allocate(plan, stock, recipes, FOODS, today, freezerGrams === undefined ? {} : { freezerGrams });
};
const row = (ingredientId: Id | null, packs: ListItem['packs'], more: Partial<ListItem> = {}): ListItem => ({
  id: `week:${ingredientId}`,
  ingredientId,
  text: '',
  packs,
  chain: null,
  list: 'week',
  checked: true,
  checkedPacks: null,
  finished: null,
  part: 1,
  neededGrams: null,
  source: 'plan',
  weekPlanId: null,
  ...more,
});

describe('what has to be bought', () => {
  it('adds up the week, in bought weight', () => {
    // 80 and 160 g of clean carrot are 100 and 200 g bought; two eggs of 53.4 g clean are 120 g.
    const { needs, later, uses, free } = run([
      [1, 'lunch', [['carrot', 80]]],
      [
        3,
        'dinner',
        [
          ['carrot', 160],
          ['egg', 106.8],
        ],
      ],
    ]);
    expect(needs).toHaveLength(2);
    expect(needs[0]).toMatchObject({ ingredientId: 'carrot', firstUse: day(1) });
    expect(needs[0]!.grams).toBeCloseTo(300, 9);
    expect(needs[0]!.usedGrams).toBeCloseTo(300, 9);
    expect(needs[1]!.grams).toBeCloseTo(120, 9);
    expect([later, uses, free]).toEqual([[], [], []]);
  });

  it('takes from the stock first', () => {
    const { needs, uses, free } = run(
      [[1, 'lunch', [['rice', 300]]]],
      [stockItem('s', 'rice', 200, 300), stockItem('o', 'oats', 50, 300)],
    );
    expect(uses).toEqual([{ stockId: 's', ingredientId: 'rice', batchId: 'b0', date: day(1), grams: 200 }]);
    expect(needs).toEqual([{ ingredientId: 'rice', grams: 100, firstUse: day(1), usedGrams: 100 }]);
    expect(free).toEqual([stockItem('o', 'oats', 50, 300)]);
  });

  it('buys a second pack when the first does not last once opened', () => {
    // Milk keeps 8 days closed and 4 opened: opened on Sunday, it is gone by Thursday.
    const milk = (...days: number[]) => run(onDays(days, 'breakfast', [['milk', 100]])).needs[0]!;
    expect(choosePacks(milk(0, 4).grams, FOODS.get('milk')!.packs)).toMatchObject([
      { grams: 1000, count: 1 },
    ]);
    expect(choosePacks(milk(0, 6).grams, FOODS.get('milk')!.packs)).toMatchObject([
      { grams: 1000, count: 2 },
    ]);
    expect(milk(0, 6).usedGrams).toBe(200);
    // A spread keeps 3 days opened: Sunday to Wednesday and Thursday to Saturday.
    const spread = run(onDays([0, 1, 2, 3, 4, 5, 6], 'breakfast', [['spread', 20]])).needs[0]!;
    expect(choosePacks(spread.grams, FOODS.get('spread')!.packs)).toMatchObject([{ grams: 200, count: 2 }]);
  });

  it('counts an opened pack at home only while it is good', () => {
    const { needs, uses } = run(onDays([0, 2], 'breakfast', [['milk', 100]]), [
      stockItem('s', 'milk', 500, 1, { opened: true }),
    ]);
    expect(uses.map((use) => [use.date, use.grams])).toEqual([[day(0), 100]]);
    expect(needs).toMatchObject([{ grams: 100, firstUse: day(2) }]);
  });

  it('gives food that ends first to the first meal', () => {
    const { uses } = run(onDays([0, 5], 'lunch', [['radish', 100]]), [
      stockItem('late', 'radish', 100, 6, { opened: true }),
      stockItem('soon', 'radish', 100, 1, { opened: true }),
    ]);
    expect(uses.map((use) => use.stockId)).toEqual(['soon', 'late']);
  });

  it('leaves out food past its date, raw meat of unknown age and foods nobody knows', () => {
    const stock = [
      stockItem('old', 'rice', 500, -2),
      stockItem('unsure', 'mince', 400, null),
      stockItem('strange', 'gone', 400, 5),
    ];
    const { needs, uses, free } = run(
      [
        [
          0,
          'dinner',
          [
            ['rice', 100],
            ['mince', 400],
          ],
        ],
      ],
      stock,
    );
    expect(uses).toEqual([]);
    expect(needs.map((need) => need.grams)).toEqual([100, 400]);
    expect(free.some((item) => item.ingredientId === 'gone')).toBe(false);
  });

  it('gives one use per stock item when an ingredient is in two groups', () => {
    const { uses } = run(
      [
        [
          0,
          'dinner',
          [
            ['onion', 80, '', 'sauce'],
            ['onion', 70, '', 'pan'],
            ['onion', 50, 'r', 'top'],
          ],
        ],
      ],
      [stockItem('s', 'onion', 500, 10)],
    );
    expect(uses).toHaveLength(1);
    expect(uses[0]!.grams).toBeCloseTo(200, 9);
  });

  it('has nothing to do in an empty week', () => {
    expect(allocate(week([], []), [], recipeMap(), FOODS, TRIP)).toEqual({
      uses: [],
      free: [],
      needs: [],
      later: [],
    });
  });
});

describe('speciality items', () => {
  const saffron: Cooked = [2, 'dinner', [['saffron', 0.2]]];
  it('go on the main list when the week needs them', () => {
    // The pack of 1 g leaves 0.8 g, more than the 0.2 g of a week.
    expect(run([saffron]).needs).toEqual([
      { ingredientId: 'saffron', grams: 0.2, firstUse: day(2), usedGrams: 0.2 },
    ]);
  });
  it('are only refilled when less than a week is left', () => {
    const { needs } = run([saffron], [stockItem('s', 'saffron', 0.3, 300)]);
    expect(needs).toHaveLength(1);
    expect(needs[0]).toMatchObject({ refill: true, firstUse: day(2) });
    expect(needs[0]!.grams).toBeCloseTo(0.1, 9);
    expect(run([saffron], [stockItem('s', 'saffron', 0.5, 300)]).needs).toEqual([]);
  });
});

describe('the freezer', () => {
  const mince = (n: number): Cooked => [n, 'dinner', [['mince', 400]]];
  const bought = (id: string, grams: number) => stockItem(id, 'mince', grams, 0);

  it('mince for Friday is bought once and frozen', () => {
    expect(run([mince(5)], [], 1000).needs).toEqual([
      { ingredientId: 'mince', grams: 400, firstUse: day(5), usedGrams: 400 },
    ]);
    const after = run([mince(5)], [bought('s', 400)], 1000);
    expect(after.needs).toEqual([]);
    expect(after.uses).toEqual([
      { stockId: 's', ingredientId: 'mince', batchId: 'b0', date: day(5), grams: 400, freeze: true },
    ]);
  });

  it('gets no mark where there is no room, and stays on the list', () => {
    const { needs, uses } = run([mince(5)], [bought('s', 400)], 0);
    expect(uses).toEqual([]);
    expect(needs).toMatchObject([{ ingredientId: 'mince', grams: 400 }]);
  });

  it('never freezes again what was thawed, or what is raw on the plate', () => {
    expect(run([mince(4)], [stockItem('s', 'mince', 400, 1, { thawed: true })]).uses).toEqual([]);
    const chives: Cooked = [2, 'lunch', [['chives', 10, 'rp']]];
    expect(run([chives], [stockItem('s', 'chives', 25, 100, { place: 'freezer' })]).uses).toEqual([]);
    expect(run([chives], [stockItem('s', 'chives', 25, 1)]).uses).toEqual([]);
    // Cooked, frozen chives are fine; and berries are sold frozen, they may be eaten raw.
    const cooked: Cooked = [2, 'lunch', [['chives', 10]]];
    expect(run([cooked], [stockItem('s', 'chives', 25, 100, { place: 'freezer' })]).uses).toHaveLength(1);
    const berries: Cooked = [2, 'snack', [['berries', 100, 'rp']]];
    expect(run([berries], [stockItem('s', 'berries', 500, 100, { place: 'freezer' })]).uses).toHaveLength(1);
  });

  it('does not thaw a large portion for a dish that lies there in two', () => {
    // Thawed mince keeps a day, so the rest of 474 g would be lost for the later dish.
    const frozen = (id: string, grams: number) => stockItem(id, 'mince', grams, 50, { place: 'freezer' });
    const { uses, needs } = run(
      [
        [2, 'lunch', [['mince', 218]]],
        [5, 'dinner', [['mince', 474]]],
      ],
      [frozen('a', 474), frozen('b', 217), frozen('c', 1)],
    );
    expect(needs).toEqual([]);
    expect(uses.filter((use) => use.batchId === 'b1')).toMatchObject([{ stockId: 'a', grams: 474 }]);
  });

  it('does not eat frozen portions today to freeze fresh meat instead', () => {
    // 768 + 52 g fresh for 576 + 192 g today; frozen 32 + 308 g for the 340 g and 440 g for the last.
    const frozen = (id: string, grams: number) => stockItem(id, 'mince', grams, 50, { place: 'freezer' });
    const dishes: Cooked[] = [
      [0, 'dinner', [['mince', 576]]],
      [0, 'lunch', [['mince', 192]]],
      [2, 'lunch', [['mince', 340]]],
      [4, 'lunch', [['mince', 440]]],
    ];
    const stock = [
      stockItem('p', 'mince', 768, 0),
      stockItem('q', 'mince', 52, 0),
      frozen('x', 32),
      frozen('y', 308),
      frozen('z', 440),
    ];
    const { uses, needs } = run(dishes, stock, undefined, day(0));
    expect(needs).toEqual([]);
    expect(uses.filter((use) => use.freeze)).toEqual([]);
    expect(uses.filter((use) => use.batchId === 'b3')).toMatchObject([{ stockId: 'z', grams: 440 }]);
  });

  it('freezes nothing for the same day', () => {
    // 60 g today open both packs of 40 g; two days later the second is over, so 10 g are missing.
    const { uses, needs } = run(
      [
        [0, 'lunch', [['chives', 60]]],
        [4, 'lunch', [['chives', 10, 'r']]],
      ],
      [stockItem('p', 'chives', 40, 5), stockItem('q', 'chives', 40, 5)],
      undefined,
      day(0),
    );
    expect(uses.filter((use) => use.freeze)).toEqual([]);
    expect(needs).toMatchObject([{ grams: 10, firstUse: day(4) }]);
  });

  it('uses food that lasts by itself before it freezes any', () => {
    const { uses } = run(
      [[4, 'breakfast', [['bread', 100]]]],
      [stockItem('ends', 'bread', 100, 1), stockItem('lasts', 'bread', 100, 6)],
    );
    expect(uses.map((use) => [use.stockId, use.freeze])).toEqual([['lasts', undefined]]);
  });

  it('daily bread: the last two days are frozen, or bought later when there is no room', () => {
    // Bread keeps 5 days from Saturday, so until Thursday.
    const bread = onDays([0, 1, 2, 3, 4, 5, 6], 'breakfast', [['bread', 50]]);
    expect(run(bread, [], 1000)).toMatchObject({ needs: [{ grams: 350, usedGrams: 350 }], later: [] });
    const { needs, later } = run(bread, [], 0);
    expect(needs).toEqual([{ ingredientId: 'bread', grams: 250, firstUse: day(0), usedGrams: 250 }]);
    expect(later).toEqual([
      { ingredientId: 'bread', grams: 50, firstUse: day(5) },
      { ingredientId: 'bread', grams: 50, firstUse: day(6) },
    ]);
  });

  it('counts frozen goods by whole packs and gives them the room first', () => {
    // 750 g of peas take 1,125 g; 400 g of mince 400.
    const both: Cooked[] = [[1, 'lunch', [['peas', 100]]], mince(4)];
    const frozen = (room: number) => run(both, [bought('s', 400)], room).uses.length;
    expect(frozen(1525)).toBe(1);
    expect(frozen(1524)).toBe(0);
  });
});

describe('not before its time', () => {
  it('garnish is bought on the day, and is on the list once it lasts', () => {
    // Chives keep 5 days: not from Saturday to Friday, but from Sunday.
    const friday: Cooked[] = [[5, 'lunch', [['chives', 10, 'rp']]]];
    const need = { ingredientId: 'chives', grams: 10, firstUse: day(5) };
    expect(run(friday)).toMatchObject({ needs: [], later: [need] });
    expect(run(friday, [], undefined, day(0))).toMatchObject({ needs: [need], later: [] });
  });

  it('raw fish is no garnish', () => {
    const { needs, later } = run([[5, 'lunch', [['fish', 100, 'rp']]]]);
    expect(needs).toMatchObject([{ ingredientId: 'fish', grams: 100 }]);
    expect(later).toEqual([]);
  });

  it('the dinner on the last day waits for that day', () => {
    const saturday: Cooked[] = [
      [
        6,
        'dinner',
        [
          ['mince', 400],
          ['rice', 100],
        ],
      ],
    ];
    for (const room of [0, 1000]) {
      const { needs, later } = run(saturday, [], room);
      expect(needs.map((need) => need.ingredientId)).toEqual(['rice']);
      expect(later).toEqual([{ ingredientId: 'mince', grams: 400, firstUse: day(6) }]);
    }
    // Lunch does not wait, nor does a pot from the day before.
    expect(run([[6, 'lunch', [['mince', 400]]]]).later).toEqual([]);
    const friday = weekOf([5, 'dinner', [['mince', 400]]]);
    friday.plan.meals = [meal('person-a', 6, 'dinner', 'b0', 1)];
    expect(allocate(friday.plan, [], friday.recipes, FOODS, TRIP).later).toEqual([]);
  });

  it('frozen goods wait only if no other meal needs them', () => {
    const last: Cooked = [6, 'dinner', [['peas', 100]]];
    expect(run([last])).toMatchObject({ needs: [], later: [{ ingredientId: 'peas', grams: 100 }] });
    expect(run([[2, 'lunch', [['peas', 50]]], last])).toMatchObject({ needs: [{ grams: 150 }], later: [] });
  });

  it('frozen bread goes to breakfast before the last dinner', () => {
    const { uses, later } = run(
      [
        [6, 'dinner', [['bread', 100]]],
        [6, 'breakfast', [['bread', 100]]],
      ],
      [stockItem('s', 'bread', 100, 60, { place: 'freezer' })],
      0,
    );
    expect(uses.map((use) => use.batchId)).toEqual(['b1']);
    expect(later).toMatchObject([{ grams: 100, firstUse: day(6) }]);
  });

  it('takes no frozen food from meals that cannot wait', () => {
    // 160 g fresh and 28 g frozen for 150 g today and 30 g raw tomorrow; the last dinner gets the rest.
    const { needs, later } = run(
      [
        [0, 'lunch', [['chives', 150]]],
        [1, 'lunch', [['chives', 30, 'r']]],
        [6, 'dinner', [['chives', 68]]],
      ],
      [
        stockItem('fresh', 'chives', 160, 4, { opened: true }),
        stockItem('frozen', 'chives', 28, 100, { place: 'freezer' }),
      ],
      undefined,
      day(0),
    );
    expect(needs).toEqual([]);
    expect(later).toMatchObject([{ ingredientId: 'chives', firstUse: day(6) }]);
    expect(later[0]!.grams).toBeCloseTo(150 + 30 + 68 - 160 - 28, 9);
  });

  it('knows no past days', () => {
    const { needs, uses } = run(onDays([0, 1, 4], 'lunch', [['rice', 100]]), [], undefined, day(2));
    expect(needs).toEqual([{ ingredientId: 'rice', grams: 100, firstUse: day(4), usedGrams: 100 }]);
    expect(uses).toEqual([]);
  });
});

describe('two plans', () => {
  const nextWeek = (...cooked: Cooked[]) => {
    const next = weekOf(...cooked.map(([n, slot, rows]): Cooked => [n + 7, slot, rows]));
    next.plan = { ...next.plan, id: 'next', weekStart: day(7), shoppingDay: day(6) };
    next.plan.batches.forEach((one) => (one.id = `next-${one.id}`));
    next.plan.meals.forEach((one) => (one.batchId = `next-${one.batchId}`));
    const recipes = new Map(
      [...next.recipes].map(([id, recipe]) => [`next-${id}`, { ...recipe, id: `next-${id}` }]),
    );
    next.plan.batches.forEach((one) => (one.recipeId = `next-${one.recipeId}`));
    return { plan: next.plan, recipes };
  };

  it('keeps what an open plan has reserved', () => {
    const old = weekOf([6, 'dinner', [['rice', 300]]]);
    const next = nextWeek([0, 'lunch', [['rice', 300]]]);
    const recipes = new Map([...old.recipes, ...next.recipes]);
    const stock = [stockItem('s', 'rice', 500, 300)];
    // Shopping on Friday, Saturday is not cooked yet.
    const seen = allocate(next.plan, stock, recipes, FOODS, day(5), { open: [old.plan] });
    expect(seen.uses).toMatchObject([{ batchId: 'next-b0', grams: 200 }]);
    expect(seen.needs).toMatchObject([{ grams: 100 }]);
    expect(allocate(week([], []), stock, recipes, FOODS, day(5), { open: [old.plan] }).free).toMatchObject([
      { id: 's', grams: 200 },
    ]);
    // Without it the list would be too short.
    expect(needs(next.plan, stock, recipes, FOODS, day(5))).toEqual([]);
  });

  it('brings the food for the last dinner on the next trip', () => {
    const old = weekOf([6, 'dinner', [['mince', 400]]]);
    const next = nextWeek([0, 'lunch', [['mince', 400]]]);
    const recipes = new Map([...old.recipes, ...next.recipes]);
    expect(allocate(next.plan, [], recipes, FOODS, day(6), { open: [old.plan] }).needs).toEqual([
      { ingredientId: 'mince', grams: 800, firstUse: day(6), usedGrams: 800 },
    ]);
  });

  it('serves the last dinner first on its own day', () => {
    // As when it is cooked: the pack at home is for tonight, tomorrow's is bought.
    const old = weekOf([6, 'dinner', [['mince', 400]]]);
    const next = nextWeek([0, 'lunch', [['mince', 400]]]);
    const recipes = new Map([...old.recipes, ...next.recipes]);
    const stock = [stockItem('s', 'mince', 400, 7)];
    const seen = allocate(next.plan, stock, recipes, FOODS, day(6), { open: [old.plan] });
    expect(seen.uses).toEqual([]);
    expect(seen.needs).toMatchObject([{ grams: 400, firstUse: day(7) }]);
  });
});

describe('cooking later or earlier than planned', () => {
  const { plan, recipes } = weekOf(...onDays([0, 3], 'lunch', [['rice', 200]]));
  const stock = [stockItem('s', 'rice', 500, 300)];
  it('counts the batch as cooked today', () => {
    expect(allocate(plan, stock, recipes, FOODS, day(2)).uses.map((use) => use.batchId)).toEqual(['b1']);
    expect(allocate(plan, stock, recipes, FOODS, day(2), { batchId: 'b0' }).uses).toEqual([
      { stockId: 's', ingredientId: 'rice', batchId: 'b0', date: day(2), grams: 200 },
    ]);
    expect(stockAfterCooking(plan, 'b0', stock, recipes, FOODS, day(2))).toMatchObject([
      { id: 's', grams: 300, opened: true },
    ]);
  });
});

describe('the stock after a step', () => {
  it('has an item per pack bought, and loose goods as one', () => {
    const list = [
      row('mince', [{ grams: 400, count: 2 }]),
      row('carrot', [{ grams: 100, count: 3 }]),
      row(null, [{ grams: 1, count: 1 }]),
      // Something else was bought than what was asked for.
      row('milk', [{ grams: 1000, count: 2 }], {
        checkedPacks: [{ grams: 1000, count: 1 }],
      }),
    ];
    const stock = [stockItem('s', 'rice', 500, 300)];
    const after = stockAfterShopping(list, stock, FOODS, TRIP);
    expect(after.map((item) => [item.ingredientId, item.grams, item.useBy, item.place])).toEqual([
      ['rice', 500, day(300), 'fridge'],
      ['mince', 400, day(0), 'fridge'],
      ['mince', 400, day(0), 'fridge'],
      ['carrot', 300, day(20), 'fridge'],
      ['milk', 1000, day(7), 'fridge'],
    ]);
    expect(new Set(after.map((item) => item.id)).size).toBe(5);
    expect(stock).toEqual([stockItem('s', 'rice', 500, 300)]);
  });

  const cook = (rows: Row[], stock: StockItem[]) => {
    const { plan, recipes } = weekOf([0, 'dinner', rows]);
    return stockAfterCooking(plan, 'b0', stock, recipes, FOODS, day(0));
  };
  it('opens a pack, which then ends sooner', () => {
    expect(cook([['milk', 300]], [stockItem('s', 'milk', 1000, 7)])).toEqual([
      stockItem('s', 'milk', 700, 4, { opened: true }),
    ]);
    // Its own date comes first.
    expect(cook([['milk', 300]], [stockItem('s', 'milk', 1000, 2)])).toMatchObject([{ useBy: day(2) }]);
    // An open pack does not start again.
    expect(cook([['milk', 300]], [stockItem('s', 'milk', 900, 1, { opened: true })])).toEqual([
      stockItem('s', 'milk', 600, 1, { opened: true }),
    ]);
  });
  it('leaves loose and frozen goods as they are, and removes empty packs', () => {
    expect(cook([['carrot', 80]], [stockItem('s', 'carrot', 500, 9)])).toEqual([
      stockItem('s', 'carrot', 400, 9),
    ]);
    const peas = stockItem('s', 'peas', 750, 100, { place: 'freezer' });
    expect(cook([['peas', 250]], [peas])).toMatchObject([{ grams: 500, useBy: day(100), place: 'freezer' }]);
    expect(cook([['peas', 750]], [peas])).toEqual([]);
  });
  it('thaws the rest of a frozen portion', () => {
    // Mince keeps 1 day, bread would keep 5; thawed food at most 2.
    const frozen = (id: Id) => stockItem('s', id, 400, 50, { place: 'freezer' });
    expect(cook([['mince', 300]], [frozen('mince')])).toMatchObject([
      { grams: 100, thawed: true, opened: true, place: 'fridge', useBy: day(1) },
    ]);
    expect(cook([['bread', 300]], [frozen('bread')])).toMatchObject([{ thawed: true, useBy: day(2) }]);
  });
});
