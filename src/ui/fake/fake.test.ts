import { afterEach, describe, expect, it, vi } from 'vitest';
import { allocate, itemsForBatch, mealKey, mealNutrition } from '../model/logic.ts';
import { setListWriter, UndoRefused, type ListWriter } from '../port.ts';
import { weekInput } from '../week/index.ts';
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
  it('has 8 dishes and 32 foods, two with groups and one with a plate item at least', () => {
    const s = createFakePort().getSnapshot();
    expect(s.recipes.size).toBe(8);
    expect(s.ingredients.size).toBe(32);
    const dishes = [...s.recipes.values()];
    expect(dishes.filter((r) => r.items.some((i) => i.group)).length).toBeGreaterThanOrEqual(2);
    expect(dishes.some((r) => r.items.some((i) => i.plate))).toBe(true);
  });

  it.each(SCENARIO_NAMES)('%s is consistent', (scenario) => {
    const found = problemsOf(createFakePort(scenario));
    const wrong: Partial<Record<typeof scenario, number>> = { brokenPlan: 2, unknownDish: 1 };
    expect(found.length).toBe(wrong[scenario] ?? 0);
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
    const rice = stock.find((i) => i.ingredientId === 'rice')!;
    const use = { lotId: rice.id, grams: 100, opens: true };
    for (const opId of ['a', 'b']) {
      const log = { batchId, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null };
      await port.dispatch({ opId, kind: 'cookBatch', batches: [{ batchId, uses: [use] }], logs: [log] });
    }
    expect(port.getSnapshot().stock.find((i) => i.id === rice.id)!.grams).toBe(rice.grams - 100);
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
      today: FAKE_TODAY,
      open: [],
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

describe('lactose-free', () => {
  it('has a swapped pot with `insteadOf`, one to ask about and a kept portion', () => {
    const s = createFakePort('lactoseFree').getSnapshot();
    const plan = s.plans[0]!;
    const swapped = plan.batches.filter((b) => b.swaps);
    expect(swapped.length + s.ask!.length).toBeGreaterThan(0);
    expect(s.people[1]!.lactoseFree).toEqual({ fine: ['ripened'] });
    expect(s.householdItems.find((i) => i.madeOf)?.madeOf?.swaps).toEqual({
      yoghurt: 'yoghurt-lactose-free',
    });
    for (const batch of swapped) {
      const rows = itemsForBatch(plan, batch.id, s.recipes, s.ingredients);
      expect(rows).toContainEqual(
        expect.objectContaining({ ingredientId: 'yoghurt-lactose-free', insteadOf: 'yoghurt' }),
      );
    }
  });

  it('stores swaps with "cooked", and Undo takes both back', async () => {
    const port = createFakePort('lactoseFree');
    const batch = () => port.getSnapshot().plans[0]!.batches.find((b) => b.id === id)!;
    const id = port.getSnapshot().plans[0]!.batches.find((b) => !b.cooked)!.id;
    const before = batch().swaps;
    const swaps = { yoghurt: 'yoghurt-lactose-free' };
    const log = { batchId: id, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null };
    const batches = [{ batchId: id, uses: [] }];
    await port.dispatch({ opId: 'c', kind: 'cookBatch', batches, logs: [log], swaps: { [id]: swaps } });
    expect(batch()).toMatchObject({ cooked: true, swaps });
    await port.dispatch({ opId: 'u', kind: 'undo', of: 'c' });
    expect(batch().swaps).toEqual(before);
    expect(batch().cooked).toBeFalsy();
  });
});

it('answers password, sign-out, delete and wipe as told', async () => {
  const port = createFakePort();
  Object.assign(port.replies, {
    changePassword: 'wrong',
    signOut: 'unsent',
    deleteAll: { waitSeconds: 30 },
    settleWipe: 'offline',
  });
  expect(await port.changePassword('a', 'b')).toBe('wrong');
  expect(await port.signOut({ discardUnsent: false })).toBe('unsent');
  expect(await port.deleteAll('a')).toEqual({ waitSeconds: 30 });
  expect(await port.settleWipe('a', 'old')).toBe('offline');
  expect(port.getSnapshot().plans).toHaveLength(1);
  expect(await port.signOut({ discardUnsent: true })).toBe('ok');
  expect(port.getSnapshot().plans).toHaveLength(0);
});

describe('the allocation', () => {
  it('has `later`, `takenOverGrams`, `refill`, `freeze` and bought weight', () => {
    const s = createFakePort('nextWeek').getSnapshot();
    const { needs, later, uses } = s.allocation;
    expect(needs.some((n) => n.takenOverGrams! > 0)).toBe(true);
    expect(later.length).toBeGreaterThan(0);
    const current = createFakePort().getSnapshot();
    expect(current.allocation.needs.some((n) => n.refill)).toBe(true);
    expect(current.allocation.uses.some((u) => u.freeze)).toBe(true);
    // Thighs have bones: more is bought than is eaten.
    const plan = current.plans[0]!;
    const batch = plan.batches.find((b) => !b.cooked && b.recipeId === 'chicken-tray')!;
    const [edible] = itemsForBatch(plan, batch.id, s.recipes, s.ingredients);
    const bought = allocate({ ...plan, batches: [batch] }, [], s.recipes, s.ingredients, FAKE_TODAY);
    expect(bought.needs.find((n) => n.ingredientId === 'chicken')!.grams).toBeCloseTo(edible!.grams / 0.7);
    expect(uses.length).toBeGreaterThan(0);
  });
});

it('adds a stock-up row to this trip once, without touching the row', async () => {
  const port = createFakePort();
  const row = port.getSnapshot().list.find((i) => i.list === 'stockUp')!;
  const week = () =>
    port.getSnapshot().list.filter((i) => i.list === 'week' && i.ingredientId === row.ingredientId);
  await port.dispatch({ opId: 'add', kind: 'addToTrip', itemId: row.id });
  await port.dispatch({ opId: 'again', kind: 'addToTrip', itemId: row.id });
  expect(week()).toHaveLength(1);
  expect(week()[0]).toMatchObject({ source: 'manual', packs: row.packs, weekPlanId: row.weekPlanId });
  expect(port.getSnapshot().list.find((i) => i.id === row.id)).toEqual(row);
  await port.dispatch({ opId: 'u', kind: 'undo', of: 'add' });
  expect(week()).toHaveLength(0);
});

describe('what the list step registers', () => {
  afterEach(() => {
    setListWriter(null);
    vi.restoreAllMocks();
  });

  it('may throw: the change and Undo stand, and the list says it is out of date', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let broken = true;
    setListWriter(() => {
      if (broken) throw new Error('broken');
    });
    const port = createFakePort();
    await port.dispatch({ opId: 'a', kind: 'saveSettings', patch: { freezerGrams: 0 } });
    expect(port.getSnapshot().settings.freezerGrams).toBe(0);
    expect(port.getSnapshot().listOutOfDate).toBe(true);
    await port.dispatch({ opId: 'u', kind: 'undo', of: 'a' });
    expect(port.getSnapshot().settings.freezerGrams).toBe(1500);
    expect(port.getSnapshot().listOutOfDate).toBe(true);
    expect(logged).toHaveBeenCalled();
    broken = false;
    await port.dispatch({ opId: 'b', kind: 'saveSettings', patch: { freezerGrams: 0 } });
    expect(port.getSnapshot().listOutOfDate).toBe(false);
  });

  it('can change and drop the planned rows of a scenario', async () => {
    const port = createFakePort();
    const [first, second] = port.getSnapshot().list;
    setListWriter((tx) =>
      tx.auto((auto) => {
        auto.put('list_items', first!.id, { packs: [{ grams: 7, count: 7 }] });
        auto.remove('list_items', second!.id);
      }),
    );
    await port.dispatch({ opId: 'a', kind: 'saveSettings', patch: { freezerGrams: 0 } });
    const list = port.getSnapshot().list;
    expect(list.find((i) => i.id === first!.id)!.packs).toEqual([{ grams: 7, count: 7 }]);
    expect(list.map((i) => i.id)).not.toContain(second!.id);
  });

  /** One row of its own, saying which dish is cooked first: as `writeList`, by `auto`. */
  const writer: ListWriter = (tx, s) =>
    tx.auto((auto) =>
      auto.put('list_items', 'derived', {
        planId: s.plans[0]!.id,
        source: 'manual',
        list: 'week',
        part: 1,
        text: s.plans[0]!.batches[0]!.recipeId,
        packs: [],
        dropped: false,
      }),
    );

  it('runs after a change, on the new data, and one Undo takes both back', async () => {
    setListWriter(writer);
    const port = createFakePort();
    const derived = () => port.getSnapshot().list.find((i) => i.id === 'derived')?.text;
    const plan = port.getSnapshot().plans[0]!;
    const [first, ...rest] = plan.batches;
    const before = first!.recipeId;
    const swapped = { ...plan, batches: [{ ...first!, recipeId: 'ash' }, ...rest] };
    await port.dispatch({ opId: 'swap', kind: 'savePlan', plan: swapped, chains: [] });
    expect(derived()).toBe('ash');
    await port.dispatch({ opId: 'u', kind: 'undo', of: 'swap' });
    expect(derived()).toBe(before);
    await port.remote({ opId: 'r', kind: 'savePlan', plan: swapped, chains: [] });
    expect(derived()).toBe('ash');
  });
});

it('gives nobody the swapped version of a food they go without', () => {
  const s = createFakePort('lactoseFree').getSnapshot();
  const plan = s.plans[0]!;
  // A pot where the yoghurt is added on the plate.
  const batch = plan.batches.find((b) => b.swaps && b.recipeId === 'ash')!;
  const [first] = plan.meals.filter((m) => m.batchId === batch.id);
  const without = {
    ...plan,
    meals: plan.meals.map((m) => (m === first ? { ...m, without: ['yoghurt'] } : m)),
  };
  const yoghurt = (of: typeof plan) =>
    itemsForBatch(of, batch.id, s.recipes, s.ingredients).find((r) => r.insteadOf === 'yoghurt')!;
  expect(yoghurt(plan).plate!.map((p) => p.mealKey)).toContain(mealKey(first!));
  expect(yoghurt(without).plate!.map((p) => p.mealKey)).not.toContain(mealKey(first!));
  expect(yoghurt(without).grams).toBeLessThan(yoghurt(plan).grams);
  const kcal = (of: typeof plan) =>
    mealNutrition(of, mealKey(first!), s.recipes, s.ingredients, s.people).kcal;
  expect(kcal(without)).toBeLessThan(kcal(plan));
});

it('builds a real week from the built-in recipes', async () => {
  const port = createFakePort('real');
  const s = port.getSnapshot();
  expect(s.recipes.size).toBeGreaterThanOrEqual(85);
  expect(s.plans).toEqual([]);
  expect(s.stock).toEqual([]);
  const input = weekInput(s, FAKE_TODAY, '2027-01-09');
  const built = await port.build(input, new AbortController().signal);
  const plan = 'plan' in built ? built.plan : built.closest;
  await port.dispatch({ opId: 'use', kind: 'savePlan', plan, chains: [] });
  const after = port.getSnapshot();
  expect(after.plans[0]!.batches.length).toBeGreaterThan(3);
  for (const batch of after.plans[0]!.batches) expect(after.recipes.has(batch.recipeId)).toBe(true);
  expect(after.allocation.needs.length).toBeGreaterThan(5);
});
