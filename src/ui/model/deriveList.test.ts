// The list out of a plan, on the invented data: packs that cover the need, nothing
// bought twice, nothing lost. Hand-made results of the planning logic are in
// deriveList.rich.test.ts, two phones in deriveList.sim.test.ts.
import { describe, expect, it } from 'vitest';
import type { ListItem, StockItem, WeekPlan } from '../../domain/types.ts';
import { rowId } from '../../sync/ids.ts';
import { ingredients, recipes } from '../fake/data.ts';
import { FAKE_TODAY as TODAY } from '../fake/port.ts';
import { currentPlans, deriveAll, deriveList, openPlans, type ListChanges } from './deriveList.ts';
import { allocate, toPacks } from './logic.ts';

/** One dish of lentil soup: 180 g lentils, 250 g carrots, 100 g onions, oil, parsley. */
const soup = (patch: Partial<WeekPlan> = {}, scale = 1): WeekPlan => ({
  id: 'p1',
  weekStart: '2027-01-03',
  shoppingDay: '2027-01-02',
  batches: [{ id: 'b1', recipeId: 'lentil-soup', scale, cookDate: '2027-01-08' }],
  meals: [
    { personId: 'person-a', date: '2027-01-08', slot: 'dinner', kind: 'batch', batchId: 'b1', share: 0.55 },
    { personId: 'person-b', date: '2027-01-08', slot: 'dinner', kind: 'batch', batchId: 'b1', share: 0.45 },
  ],
  guests: [],
  ...patch,
});

const lot = (ingredientId: string, grams: number): StockItem => ({
  id: `lot-${ingredientId}-${grams}`,
  ingredientId,
  grams,
  opened: false,
  useBy: null,
  place: 'cupboard',
  level: 'exact',
});

const derive = (rows: ListItem[], plan = soup(), stock: StockItem[] = [], open: WeekPlan[] = []) =>
  deriveList(plan, open, rows, stock, recipes, ingredients, TODAY, null);

/** What the store holds after the changes. */
function after(rows: ListItem[], { put, remove }: ListChanges): ListItem[] {
  const gone = new Set([...remove, ...put.map((r) => r.id)]);
  return [...rows.filter((r) => !gone.has(r.id)), ...put];
}

const rowsFor = (rows: ListItem[], ingredientId: string) =>
  rows.filter((r) => r.ingredientId === ingredientId).sort((a, b) => a.part - b.part);
const tick = (row: ListItem, packs = row.packs): ListItem => ({ ...row, checked: true, checkedPacks: packs });
const finished = (row: ListItem): ListItem => ({ ...tick(row), finished: { trip: 1, on: TODAY } });
const bag = (count: number) => [{ grams: 1000, count }];
const change = (rows: ListItem[], id: string, to: (row: ListItem) => ListItem) =>
  rows.map((r) => (r.id === id ? to(r) : r));

describe('deriveList', () => {
  const first = after([], derive([]));

  it('gives one row per food with whole packs that cover the need, under its natural id', () => {
    expect(first.map((r) => r.ingredientId).sort()).toEqual(['carrot', 'lentils', 'oil', 'onion', 'parsley']);
    for (const row of first) {
      const grams = row.packs.reduce((a, p) => a + p.grams * p.count, 0);
      expect(grams).toBeGreaterThanOrEqual(row.neededGrams!);
      expect(row).toMatchObject({ part: 1, source: 'plan', weekPlanId: 'p1', list: 'week', checked: false });
      const { source, weekPlanId: planId, list, ingredientId, part } = row;
      expect(row.id).toBe(rowId('list_items', { source, planId, list, ingredientId, part }));
    }
    expect(rowsFor(first, 'carrot')[0]).toMatchObject({ neededGrams: 250, packs: bag(1) });
    // 80 g of parsley are two bunches of 40 g.
    expect(rowsFor(first, 'parsley')[0]!.packs).toEqual([{ grams: 40, count: 1 }]);
  });

  it('writes nothing where nothing differs', () => {
    expect(derive(first)).toEqual({ put: [], remove: [] });
    expect(derive([...first].reverse())).toEqual({ put: [], remove: [] });
  });

  it('asks only for what is not at home', () => {
    const rows = after([], derive([], soup(), [lot('carrot', 100), lot('lentils', 500)]));
    expect(rowsFor(rows, 'carrot')[0]!.neededGrams).toBe(150);
    expect(rowsFor(rows, 'lentils')).toEqual([]);
  });

  it('asks only for what is not in the trolley, by the packs that were taken', () => {
    const big = soup({}, 8); // 2,000 g carrots
    const rows = after([], derive([], big));
    const carrot = rowsFor(rows, 'carrot')[0]!;
    expect(carrot.packs).toEqual(bag(2));
    expect(
      derive(
        change(rows, carrot.id, (r) => tick(r)),
        big,
      ),
    ).toEqual({ put: [], remove: [] });
    // Only one bag was there: the rest gets a row of its own, the ticked one stays.
    const rest = derive(
      change(rows, carrot.id, (r) => tick(r, bag(1))),
      big,
    );
    expect(rest.put).toMatchObject([{ ingredientId: 'carrot', part: 11, packs: bag(1), neededGrams: 1000 }]);
    expect(rest.remove).toEqual([]);
    expect(rest.put[0]!.id).not.toBe(carrot.id);
  });

  it('takes the rest row away again when the tick is taken back', () => {
    const big = soup({}, 8);
    const rows = after([], derive([], big));
    const carrot = rowsFor(rows, 'carrot')[0]!;
    const taken = change(rows, carrot.id, (r) => tick(r, bag(1)));
    const two = after(taken, derive(taken, big));
    const unticked = change(two, carrot.id, (r) => ({ ...r, checked: false, checkedPacks: null }));
    const undone = derive(unticked, big);
    expect(undone.remove).toEqual([rowsFor(two, 'carrot')[1]!.id]);
    expect(rowsFor(after(unticked, undone), 'carrot')).toMatchObject([{ part: 1, packs: bag(2) }]);
  });

  it('adds one pack when more is needed than what was bought and put away', () => {
    // Need 400 g, 500 g bought and finished, then 800 g.
    const lentils = (grams: number) => soup({}, grams / 180);
    const rows = after([], derive([], lentils(400)));
    const row = rowsFor(rows, 'lentils')[0]!;
    expect(row.packs).toEqual([{ grams: 500, count: 1 }]);
    const bought = change(rows, row.id, finished);
    const stock = [lot('lentils', 500)];
    expect(rowsFor(after(bought, derive(bought, lentils(400), stock)), 'lentils')).toHaveLength(1);
    const more = derive(bought, lentils(800), stock).put.filter((r) => r.ingredientId === 'lentils');
    expect(more).toMatchObject([{ part: 11, packs: [{ grams: 500, count: 1 }] }]);
    expect(more[0]!.neededGrams).toBeCloseTo(300);
  });

  it('never counts a finished row as well as what it put into stock', () => {
    const carrot = rowsFor(first, 'carrot')[0]!;
    const bought = change(first, carrot.id, finished);
    // 1,000 g bought, 900 g of them gone to waste: 150 g are missing again.
    expect(derive(bought, soup(), [lot('carrot', 100)]).put).toContainEqual(
      expect.objectContaining({ ingredientId: 'carrot', part: 11, neededGrams: 150 }),
    );
  });

  it('follows a change of the week after half of the list is bought', () => {
    const half = first.map((r) => (['carrot', 'lentils'].includes(r.ingredientId!) ? tick(r) : r));
    // Another dish instead of the soup: barley, mushrooms, onions, cheese, oil.
    const swapped = soup({
      batches: [{ id: 'b1', recipeId: 'barley-risotto', scale: 1, cookDate: '2027-01-08' }],
    });
    const next = after(half, derive(half, swapped));
    const open = (rows: ListItem[]) =>
      rows
        .filter((r) => !r.checked)
        .map((r) => r.ingredientId)
        .sort();
    expect(open(next)).toEqual(['barley', 'hard-cheese', 'mushroom', 'oil', 'onion']);
    // What is in the trolley stays there.
    expect(next.filter((r) => r.checked)).toEqual(half.filter((r) => r.checked));
    // Back to the soup: the ticked food is not asked for again.
    expect(open(after(next, derive(next)))).toEqual(['oil', 'onion', 'parsley']);
  });

  it('never touches typed entries or the other plan’s rows', () => {
    const typed: ListItem = {
      id: 'mine',
      ingredientId: null,
      text: 'Spülmittel',
      packs: [],
      chain: null,
      list: 'week',
      checked: false,
      checkedPacks: null,
      finished: null,
      part: 1,
      neededGrams: null,
      source: 'manual',
      weekPlanId: 'p1',
    };
    const other: ListItem = { ...rowsFor(first, 'carrot')[0]!, id: 'other', weekPlanId: 'p2' };
    const none = soup({ batches: [], meals: [] });
    const gone = derive([...first, typed, other], none);
    expect(gone.put).toEqual([]);
    expect(gone.remove.sort()).toEqual(first.map((r) => r.id).sort());
  });

  it('keeps one row if two stand for the same', () => {
    const carrot = rowsFor(first, 'carrot')[0]!;
    const twice = [...first, { ...carrot, id: 'zzz' }];
    expect(derive(twice)).toEqual({ put: [], remove: ['zzz'] });
  });

  it('takes shop and packs from WP10, else keeps the shop of the earlier row', () => {
    const choice = () => ({ chain: 'aldi', packs: [{ grams: 5000, count: 1 }] });
    const chosen = deriveList(soup(), [], first, [], recipes, ingredients, TODAY, choice);
    expect(chosen.put).toHaveLength(first.length);
    expect(chosen.put[0]).toMatchObject({ chain: 'aldi', packs: [{ grams: 5000, count: 1 }] });

    const shopped = first.map((r) => ({ ...r, chain: 'kaufland' }));
    const carrot = rowsFor(shopped, 'carrot')[0]!;
    const taken = change(shopped, carrot.id, (r) => tick(r, [{ grams: 100, count: 1 }]));
    const rest = deriveList(soup(), [], taken, [], recipes, ingredients, TODAY, () => null);
    expect(rest.put).toMatchObject([{ ingredientId: 'carrot', part: 11, chain: 'kaufland' }]);
  });

  it('serves the other open plans’ dishes from the stock first', () => {
    // 300 g carrots at home: the soup of the day before takes 250 g of them.
    const before = soup({
      id: 'p0',
      batches: [{ id: 'b0', recipeId: 'lentil-soup', scale: 1, cookDate: '2027-01-07' }],
      meals: [
        { personId: 'person-a', date: '2027-01-07', slot: 'dinner', kind: 'batch', batchId: 'b0', share: 1 },
      ],
    });
    const rows = after([], derive([], soup(), [lot('carrot', 300)], [before]));
    expect(rowsFor(rows, 'carrot')[0]!.neededGrams).toBeCloseTo(200);
    expect(rows.every((r) => r.weekPlanId === 'p1')).toBe(true);
  });

  it('asks `toPacks` for the packs of what `allocate` misses', () => {
    const plan = soup({}, 3);
    const stock = [lot('oil', 500)];
    const needs = allocate(plan, stock, recipes, ingredients, TODAY).needs;
    const expected = toPacks(needs, () => null, { ingredients, shoppingDay: plan.shoppingDay }).items;
    const rows = after([], derive([], plan, stock));
    const packs = (list: ListItem[]) => list.map((r) => [r.ingredientId, r.packs]).sort();
    expect(packs(rows)).toEqual(packs(expected));
  });
});

describe('deriveAll', () => {
  const info = (chosen: boolean, chosenAt: string) => ({ chains: [], chosen, chosenAt });
  const all = (
    plans: WeekPlan[],
    list: ListItem[],
    planInfo = new Map(plans.map((p) => [p.id, info(true, '2027-01-02T10:00:00Z')])),
  ) => deriveAll({ plans, list, planInfo }, [], recipes, ingredients, TODAY, null);

  const next = soup({
    id: 'p2',
    weekStart: '2027-01-10',
    shoppingDay: '2027-01-09',
    batches: [{ id: 'b2', recipeId: 'lentil-soup', scale: 1, cookDate: '2027-01-12' }],
    meals: [
      { personId: 'person-a', date: '2027-01-12', slot: 'dinner', kind: 'batch', batchId: 'b2', share: 1 },
    ],
  });

  it('holds the rows of every plan with uncooked dishes', () => {
    const rows = all([soup(), next], []).put;
    expect(new Set(rows.map((r) => r.weekPlanId))).toEqual(new Set(['p1', 'p2']));
    expect(rows).toHaveLength(10);
  });

  it('drops the open rows of a plan with nothing left to cook, never a ticked one', () => {
    const list = all([soup()], []).put.map((r) => (r.ingredientId === 'carrot' ? tick(r) : r));
    const cooked = soup({ batches: [{ ...soup().batches[0]!, cooked: true }] });
    const gone = all([cooked], list);
    expect(gone.put).toEqual([]);
    const open = list.filter((r) => !r.checked).map((r) => r.id);
    expect(gone.remove.sort()).toEqual(open.sort());
  });

  it('counts the trolley of a week that was planned again under a new id', () => {
    const list = all([soup()], []).put.map((r) => (r.ingredientId === 'carrot' ? tick(r) : r));
    const again = soup({ id: 'p9' });
    const planInfo = new Map([
      ['p1', info(false, '2027-01-02T10:00:00Z')],
      ['p9', info(true, '2027-01-05T10:00:00Z')],
    ]);
    const replanned = all([soup(), again], list, planInfo);
    expect(replanned.put.map((r) => r.ingredientId).sort()).toEqual(['lentils', 'oil', 'onion', 'parsley']);
    expect(replanned.put.every((r) => r.weekPlanId === 'p9')).toBe(true);
    expect(replanned.remove).not.toContain(list.find((r) => r.checked)!.id);
    // The old plan was deleted rather than replaced: the same.
    const deleted = all([again], list, new Map([['p9', info(true, '2027-01-05T10:00:00Z')]]));
    expect(deleted.put.map((r) => r.ingredientId)).not.toContain('carrot');
  });

  it('uses, of two plans for one week, the one chosen later', () => {
    const planInfo = new Map([
      ['p1', info(true, '2027-01-02T10:00:00Z')],
      ['p9', info(true, '2027-01-03T10:00:00Z')],
    ]);
    const plans = [soup(), soup({ id: 'p9' })];
    expect(currentPlans({ plans, planInfo }).map((p) => p.id)).toEqual(['p9']);
    expect(all(plans, [], planInfo).put.every((r) => r.weekPlanId === 'p9')).toBe(true);
  });

  it('counts a plan as open while a dish of today or later is uncooked', () => {
    const planInfo = new Map();
    expect(openPlans({ plans: [soup()], planInfo }, '2027-01-08')).toHaveLength(1);
    expect(openPlans({ plans: [soup()], planInfo }, '2027-01-09')).toHaveLength(0);
  });
});
