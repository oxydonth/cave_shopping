import { describe, expect, it, vi } from 'vitest';
import { mealKey } from '../model/logic.ts';
import { UndoRefused } from '../port.ts';
import { createFakePort, FAKE_TODAY, SCENARIO_NAMES } from './index.tsx';

const problemsOf = (port: ReturnType<typeof createFakePort>) => {
  const s = port.getSnapshot();
  const found: string[] = [];
  for (const plan of s.plans) {
    const batches = new Map(plan.batches.map((b) => [b.id, b]));
    for (const b of plan.batches) if (!s.recipes.has(b.recipeId)) found.push(`recipe ${b.recipeId}`);
    for (const m of plan.meals) if (m.kind === 'batch' && !batches.has(m.batchId!)) found.push(mealKey(m));
    if (new Set(plan.meals.map(mealKey)).size !== plan.meals.length) found.push('meal twice');
  }
  for (const item of s.list)
    if (item.ingredientId && !s.ingredients.has(item.ingredientId)) found.push(item.id);
  for (const r of s.recipes.values()) {
    for (const i of r.items) if (!s.ingredients.has(i.ingredientId)) found.push(i.ingredientId);
  }
  return found;
};

describe('the invented data', () => {
  it('has 8 dishes and 25 foods, two with groups and one with a plate item at least', () => {
    const s = createFakePort().getSnapshot();
    expect(s.recipes.size).toBe(8);
    expect(s.ingredients.size).toBe(25);
    const dishes = [...s.recipes.values()];
    expect(dishes.filter((r) => r.items.some((i) => i.group)).length).toBeGreaterThanOrEqual(2);
    expect(dishes.some((r) => r.items.some((i) => i.plate))).toBe(true);
  });

  it.each(SCENARIO_NAMES)('%s is consistent', (scenario) => {
    const found = problemsOf(createFakePort(scenario));
    expect(found.length).toBe(scenario === 'brokenPlan' ? 2 : 0);
  });

  it.each(['2027-01-02', '2027-01-03', FAKE_TODAY])('has a plan and a list on %s', (today) => {
    const s = createFakePort('week', { today }).getSnapshot();
    expect(s.plans[0]!.meals.some((m) => m.date === today)).toBe(true);
    expect(s.list.length).toBeGreaterThan(3);
  });
});

describe('the fake port', () => {
  const tick = (port: ReturnType<typeof createFakePort>, opId: string) => {
    const item = port.getSnapshot().list[0]!;
    return port.dispatch({ opId, kind: 'checkItem', itemId: item.id, packs: item.packs });
  };

  it('keeps the snapshot until something changes, and tells the listeners', async () => {
    const port = createFakePort();
    const listener = vi.fn();
    port.subscribe(listener);
    const before = port.getSnapshot();
    expect(port.getSnapshot()).toBe(before);
    await tick(port, 'a');
    expect(listener).toHaveBeenCalledOnce();
    expect(port.getSnapshot().list[0]!.checked).toBe(true);
    expect(before.list[0]!.checked).toBe(false);
  });

  it('undoes an earlier step while its rows are as it left them', async () => {
    const port = createFakePort();
    await tick(port, 'a');
    await port.dispatch({ opId: 'b', kind: 'saveSettings', patch: { freezerGrams: 0 } });
    await port.dispatch({ opId: 'u', kind: 'undo', of: 'a' });
    expect(port.getSnapshot().list[0]!.checked).toBe(false);
    expect(port.getSnapshot().settings.freezerGrams).toBe(0);
  });

  it('plays the second phone', async () => {
    const port = createFakePort();
    const synced = vi.fn();
    port.onSynced(synced);
    await tick(port, 'a');
    expect(synced).not.toHaveBeenCalled();
    const item = port.getSnapshot().list[0]!;
    await port.remote({ opId: 'r', kind: 'checkItem', itemId: item.id, packs: null });
    expect(synced).toHaveBeenCalledWith(new Set(['list_items']));
    await expect(port.dispatch({ opId: 'u', kind: 'undo', of: 'a' })).rejects.toThrow(UndoRefused);
  });

  it('counts "Mark as cooked" once', async () => {
    const port = createFakePort();
    const { plans, stock } = port.getSnapshot();
    const batchId = plans[0]!.batches.find((b) => !b.cooked)!.id;
    const use = { lotId: stock[0]!.id, grams: 100, opens: true };
    for (const opId of ['a', 'b']) {
      const log = { batchId, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null };
      await port.dispatch({ opId, kind: 'cookBatch', batches: [{ batchId, uses: [use] }], logs: [log] });
    }
    expect(port.getSnapshot().stock[0]!.grams).toBe(stock[0]!.grams - 100);
  });

  it('writes rows of other packages and refuses a table it does not know', async () => {
    const port = createFakePort();
    const put = (table: string) =>
      port.dispatch({ opId: table, kind: 'rows', puts: [{ table, id: 'x', patch: { name: 'n' } }] });
    await put('pots');
    expect(port.getSnapshot().pots.at(-1)).toMatchObject({ id: 'x', name: 'n' });
    await expect(put('nothing')).rejects.toThrow(/unknown table/);
  });

  it('builds a week that keeps the meals out, or the closest one', async () => {
    const port = createFakePort('noPlan');
    const s = port.getSnapshot();
    const out = { personId: 'person-a', date: '2027-01-05', slot: 'dinner', kind: 'eatenOut' } as const;
    const input = {
      id: 'new',
      weekStart: '2027-01-03',
      shoppingDay: '2027-01-02',
      people: s.planningPeople,
      recipes: s.recipes,
      ingredients: s.ingredients,
      stock: s.stock,
      seed: 2,
      freezerGrams: 0,
      cookDays: 5,
      keep: { batches: [], meals: [out] },
      recentRecipes: [],
      guests: [],
      timeLimits: {},
      ratings: {},
    };
    const signal = new AbortController().signal;
    const built = await port.build(input, signal);
    expect('plan' in built && built.plan.meals.find((m) => mealKey(m) === mealKey(out))).toEqual(out);
    port.replies.closest = true;
    expect(await port.build(input, signal)).toHaveProperty('closest');
    await expect(port.build(input, AbortSignal.abort())).rejects.toThrow();
  });
});
