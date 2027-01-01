// privacy: sample-data. The invented people of the fake port.
// The two ports are one port over two stores: every change, undo, what the other phone sends
// and a dish that nobody here knows must work the same on both.
import { describe, expect, it, vi } from 'vitest';
import type { WeekPlan } from '../../domain/types.ts';
import { type MemorySync, type Sync } from '../../sync/index.ts';
import * as invented from '../fake/data.ts';
import { applyChange } from '../changes.ts';
import { createFakePort, FAKE_TODAY } from '../fake/port.ts';
import { openStore, setupOf, type Scenario } from '../fake/scenarios.ts';
import '../list/routes.tsx';
import { boughtActions, cookUses } from '../model/inventory.ts';
import { swapsPrint, validateWeek, weekStartOf } from '../model/logic.ts';
import { UndoRefused, type AppPort, type Change, type Snapshot } from '../port.ts';
import { weekInput } from '../week/weekInput.ts';
import { createRealPort } from './port.ts';

const today = FAKE_TODAY;

interface Under {
  port: AppPort;
  store: MemorySync;
}
const ports: Record<string, (scenario?: Scenario) => Under> = {
  'real port': (scenario = 'week') => {
    let ticks = 0;
    const now = () => Date.parse(`${today}T12:00:00Z`) + ticks++;
    const store = openStore(setupOf(scenario, today), today, now);
    return { store, port: createRealPort(store, { today: () => today, catalogue: invented }) };
  },
  'fake port': (scenario = 'week') => {
    const port = createFakePort(scenario);
    return { store: port.store, port };
  },
};

/** Waits for what a sync sets off. */
const settled = () => new Promise((done) => setTimeout(done, 0));
let ops = 0;
const op = () => `op-${++ops}`;

const plan = (s: Snapshot) => s.plans[0]!;
const personA = (s: Snapshot) => s.people.find((p) => p.id === 'person-a')!;
const openRow = (s: Snapshot) => s.list.find((i) => i.source === 'plan' && !i.checked && !i.finished)!;
const uncooked = (s: Snapshot) => plan(s).batches.find((b) => !b.cooked)!;

/** The row of a dish that a meal of the plan can be eaten out of. */
const eatenOut = (s: Snapshot): WeekPlan => {
  const meal = plan(s).meals.find((m) => m.date > today && m.kind === 'batch')!;
  const meals = plan(s).meals.map((m) =>
    m === meal ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' as const } : m,
  );
  return { ...plan(s), meals };
};

interface Case {
  scenario?: Scenario;
  /** Steps before the one looked at. */
  before?: (s: Snapshot) => Change[];
  change: (s: Snapshot) => Change;
  /** What the change shows in, the same again after Undo. */
  look: (s: Snapshot) => unknown;
  /** No undo step. */
  silent?: true;
}

const CASES: Record<Exclude<Change['kind'], 'undo'>, Case> = {
  savePerson: {
    change: () => ({ opId: op(), kind: 'savePerson', id: 'person-a', patch: { dailyKcal: 2100 } }),
    look: (s) => personA(s).dailyKcal,
  },
  saveProfile: {
    change: () => ({ opId: op(), kind: 'saveProfile', id: 'person-a', patch: { displayName: 'Kai' } }),
    look: (s) => s.profiles.map((p) => p.displayName),
  },
  savePot: {
    change: () => ({ opId: op(), kind: 'savePot', id: 'pot-new', patch: { name: 'Pan', emptyGrams: 900 } }),
    look: (s) => s.pots.map((p) => p.name),
  },
  deletePot: {
    change: (s) => ({ opId: op(), kind: 'deletePot', id: s.pots[0]!.id }),
    look: (s) => s.pots.map((p) => p.id),
  },
  saveSettings: {
    change: () => ({ opId: op(), kind: 'saveSettings', patch: { freezerGrams: 0, timeLimits: { 1: 30 } } }),
    look: (s) => [s.settings.freezerGrams, s.settings.timeLimits],
  },
  savePlan: {
    change: (s) => ({ opId: op(), kind: 'savePlan', plan: eatenOut(s), chains: [] }),
    look: (s) => plan(s).meals.filter((m) => m.kind === 'eatenOut').length,
  },
  choosePlan: {
    scenario: 'twoPlans',
    change: () => ({ opId: op(), kind: 'choosePlan', planId: 'plan-2' }),
    look: (s) => [...s.planInfo].map(([id, info]) => [id, info.chosen]),
  },
  setAvoid: {
    change: () => ({
      opId: op(),
      kind: 'setAvoid',
      personId: 'person-a',
      set: [{ what: { ingredientId: 'onion' }, when: 'raw' }],
      clear: [],
    }),
    look: (s) => personA(s).avoids,
  },
  setLabel: {
    change: () => ({ opId: op(), kind: 'setLabel', personId: 'person-a', label: 'pork', on: true }),
    look: (s) => personA(s).excludedLabels,
  },
  checkItem: {
    change: (s) => ({ opId: op(), kind: 'checkItem', itemId: openRow(s).id, packs: openRow(s).packs }),
    look: (s) => s.list.filter((i) => i.checked).map((i) => i.id),
  },
  saveItems: {
    change: () => ({
      opId: op(),
      kind: 'saveItems',
      remove: [],
      add: [
        {
          id: 'by-hand',
          ingredientId: null,
          text: 'Candles',
          packs: [],
          chain: null,
          list: 'week',
          checked: false,
          checkedPacks: null,
          finished: null,
          part: 1,
          neededGrams: null,
          source: 'manual',
          weekPlanId: null,
        },
      ],
    }),
    look: (s) => s.list.filter((i) => i.source === 'manual').map((i) => i.text),
  },
  addToTrip: {
    change: (s) => ({ opId: op(), kind: 'addToTrip', itemId: openRow(s).id }),
    look: (s) => s.list.filter((i) => i.source === 'manual').map((i) => i.ingredientId),
  },
  finishShopping: {
    before: (s) => [{ opId: op(), kind: 'checkItem', itemId: openRow(s).id, packs: openRow(s).packs }],
    change: (s) => {
      const rows = s.list.filter((i) => i.checked && !i.finished);
      const actions = boughtActions(rows, s.ingredients, today);
      const items = rows.map((i) => ({ id: i.id, chain: null }));
      return { opId: op(), kind: 'finishShopping', items, on: today, actions };
    },
    look: (s) => [
      s.list.filter((i) => i.finished).map((i) => i.id),
      s.stock.map((i) => `${i.ingredientId} ${Math.round(i.grams)}`).sort(),
    ],
  },
  cookBatch: {
    change: (s) => {
      const { id } = uncooked(s);
      const batches = cookUses(plan(s), [id], [], s.stock, s.recipes, s.ingredients, today);
      const logs = [{ batchId: id, group: '', netGrams: 1500, potId: null, cookedOn: today }];
      return { opId: op(), kind: 'cookBatch', batches, logs };
    },
    look: (s) => [
      plan(s)
        .batches.filter((b) => b.cooked)
        .map((b) => b.id),
      s.stock.length,
    ],
  },
  uncook: {
    before: (s) => [CASES.cookBatch.change(s)],
    change: (s) => {
      const { id } = plan(s).batches.find((b) => b.cooked)!;
      return { opId: op(), kind: 'uncook', batchId: id };
    },
    look: (s) => [
      plan(s)
        .batches.filter((b) => b.cooked)
        .map((b) => b.id),
      s.stock.length,
    ],
  },
  rows: {
    change: () => ({
      opId: op(),
      kind: 'rows',
      puts: [{ table: 'pots', id: 'pot-rows', patch: { name: 'Wok' } }],
    }),
    look: (s) => s.pots.map((p) => p.name),
  },
};

/** What lactose-free adds to the store. */
const MILK: Record<string, Case> = {
  'lactose-free': {
    change: () => ({
      opId: op(),
      kind: 'savePerson',
      id: 'person-a',
      patch: { lactoseFree: { fine: ['butter'] } },
    }),
    look: (s) => personA(s).lactoseFree,
  },
  'no milk at all, ticked as a label': {
    change: () => ({ opId: op(), kind: 'setLabel', personId: 'person-a', label: 'lactose', on: true }),
    look: (s) => personA(s).excludedLabels,
  },
  'what a cooked pot really used': {
    change: (s) => {
      const { id } = uncooked(s);
      const logs = [{ batchId: id, group: '', netGrams: 1500, potId: null, cookedOn: today }];
      const swaps = { [id]: { yoghurt: 'yoghurt-lactose-free' } };
      return { opId: op(), kind: 'cookBatch', batches: [{ batchId: id, uses: [] }], logs, swaps };
    },
    look: (s) => plan(s).batches.map((b) => b.swaps),
  },
  'a chosen swap of a saved week': {
    change: (s) => {
      const batch = plan(s).batches.find((b) => b.cookDate > today)!;
      const food = s.recipes.get(batch.recipeId)!.items[0]!.ingredientId;
      const batches = plan(s).batches.map((b) =>
        b.id === batch.id ? { ...b, swaps: { [food]: 'rice' } } : b,
      );
      return { opId: op(), kind: 'savePlan', plan: { ...plan(s), batches }, chains: [] };
    },
    look: (s) => plan(s).batches.map((b) => b.swaps),
  },
  'what went into a kept portion': {
    change: () => ({
      opId: op(),
      kind: 'rows',
      puts: [{ table: 'household_items', id: 'kept', patch: { madeOf: { recipeId: 'ash', swaps: {} } } }],
    }),
    look: (s) => s.householdItems.flatMap((item) => item.madeOf ?? []),
  },
};

const LATER = 'yoghurt-lactose-free';
const withYoghurt = (s: Snapshot) =>
  plan(s).batches.filter((b) =>
    s.recipes.get(b.recipeId)!.items.some((row) => row.ingredientId === 'yoghurt'),
  );
const lactoseFree = (on: boolean): Change => ({
  opId: op(),
  kind: 'savePerson',
  id: 'person-a',
  patch: { lactoseFree: on ? { fine: [] } : undefined },
});
const later = (s: Snapshot) => withYoghurt(s).filter((b) => !b.cooked && b.cookDate > today);
const storedPot = (store: MemorySync, id: string) =>
  store.snapshot().plans[0]!.batches.find((b) => b.id === id)!;
/** Every pot is stored with what it is shown with. */
const alike = ({ port, store }: Under) => {
  for (const batch of plan(port.getSnapshot()).batches)
    expect(storedPot(store, batch.id).swaps, batch.id).toEqual(batch.swaps);
};
const toBuy = (s: Snapshot) =>
  s.list.filter((row) => row.source === 'plan' && !row.checked && !row.finished).map((r) => r.ingredientId);
const saveWeek = (s: Snapshot): Change => ({ opId: op(), kind: 'savePlan', plan: plan(s), chains: [] });

describe.each(Object.entries(ports))('%s', (_, open) => {
  it.each(Object.entries({ ...CASES, ...MILK }))('stores %s, and Undo takes it back', async (_kind, one) => {
    const { port } = open(one.scenario);
    for (const change of one.before?.(port.getSnapshot()) ?? []) await port.dispatch(change);
    const was = one.look(port.getSnapshot());
    const change = one.change(port.getSnapshot());
    const heard = vi.fn();
    port.subscribe(heard);
    await port.dispatch(change);
    expect(heard).toHaveBeenCalled();
    expect(one.look(port.getSnapshot())).not.toEqual(was);
    await port.dispatch({ opId: op(), kind: 'undo', of: change.opId });
    expect(one.look(port.getSnapshot())).toEqual(was);
  });

  it('works the pots out in the step of the change, a picked dish of a pot that is due too', async () => {
    const under = open();
    const { port, store } = under;
    await port.dispatch(lactoseFree(true));
    for (const batch of later(port.getSnapshot()))
      expect(storedPot(store, batch.id).swaps).toEqual({ yoghurt: LATER });
    const s = port.getSnapshot();
    const due = plan(s).batches.find((b) => !b.cooked && b.cookDate <= today)!;
    const recipeId = later(s)[0]!.recipeId;
    const batches = plan(s).batches.map((b) => (b.id === due.id ? { ...b, recipeId } : b));
    await port.dispatch({ opId: op(), kind: 'savePlan', plan: { ...plan(s), batches }, chains: [] });
    expect(storedPot(store, due.id).swaps).toEqual({ yoghurt: LATER });
  });

  it('works a pot out anew with Undo, where what comes back no longer fits the answers', async () => {
    const under = open();
    const { port, store } = under;
    await port.dispatch(lactoseFree(true));
    const s = port.getSnapshot();
    const { id, recipeId } = later(s)[0]!;
    const meals = plan(s).meals.map(({ personId, date, slot, ...meal }) =>
      personId === 'person-a' && meal.batchId === id
        ? { personId, date, slot, kind: 'eatenOut' as const }
        : { personId, date, slot, ...meal },
    );
    const change: Change = { opId: op(), kind: 'savePlan', plan: { ...plan(s), meals }, chains: [] };
    await port.dispatch(change);
    await port.dispatch(lactoseFree(false));
    // At the store, where no port can work the pot out afterwards: it is the Undo itself.
    await applyChange(store, { opId: op(), kind: 'undo', of: change.opId }, today, invented);
    // The meals are back, and the answer given since stays.
    expect(store.snapshot().plans[0]!.meals).toEqual(plan(s).meals);
    expect(storedPot(store, id)).toMatchObject({ swapsFor: swapsPrint(recipeId, []) });
    expect(storedPot(store, id).swaps).toBeUndefined();
  });

  it('refuses Undo once the same rows have changed, and for a step it does not know', async () => {
    const { port } = open();
    const first: Change = { opId: op(), kind: 'savePot', id: 'pot-x', patch: { name: 'Pan' } };
    await port.dispatch(first);
    await port.dispatch({ opId: op(), kind: 'savePot', id: 'pot-x', patch: { name: 'Wok' } });
    const undo = (of: string) => port.dispatch({ opId: op(), kind: 'undo', of });
    await expect(undo(first.opId)).rejects.toBeInstanceOf(UndoRefused);
    await expect(undo('never')).rejects.toBeInstanceOf(UndoRefused);
  });

  it('derives the list after its own change', async () => {
    const { port } = open();
    const meals = () => plan(port.getSnapshot()).meals.filter((m) => m.kind === 'batch');
    const open_ = () => JSON.stringify(port.getSnapshot().list.filter((i) => !i.checked));
    const was = open_();
    const none = plan(port.getSnapshot()).meals.map((m) =>
      m.date < today ? m : { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' as const },
    );
    const changed = { ...plan(port.getSnapshot()), meals: none };
    await port.dispatch({ opId: op(), kind: 'savePlan', plan: changed, chains: [] });
    expect(meals().every((m) => m.date < today)).toBe(true);
    expect(open_()).not.toEqual(was);
  });

  it('follows the other phone: its change is shown, told and derived from', async () => {
    const { port, store } = open();
    const before = port.getSnapshot();
    const told: ReadonlySet<string>[] = [];
    port.onSynced((tables) => told.push(tables));
    const row = openRow(before);
    store.receive([{ table: 'list_items', id: row.id, patch: { checked: true, checkedPacks: row.packs } }]);
    await settled();
    expect(port.getSnapshot().list.find((i) => i.id === row.id)!.checked).toBe(true);
    expect(told.map((tables) => [...tables])).toEqual([['list_items']]);
    // The other phone threw out every dish still to be cooked: the list follows.
    const gone = plan(before).batches.filter((b) => !b.cooked);
    store.receive(gone.map((b) => ({ table: 'batches', id: b.id, patch: { deleted: true } })));
    await settled();
    const left = port.getSnapshot().list.filter((i) => i.source === 'plan' && !i.checked && !i.finished);
    expect(left.length).toBeLessThan(before.list.length - 1);
  });

  it('goes on beside a dish that it does not know, and warns', async () => {
    const { port, store } = open();
    const rows = port.getSnapshot().list.length;
    const batch = uncooked(port.getSnapshot());
    store.receive([{ table: 'batches', id: batch.id, patch: { recipeId: 'from-a-newer-app' } }]);
    await settled();
    const s = port.getSnapshot();
    expect(s.allocation.unknown.map((u) => u.recipeId)).toEqual(['from-a-newer-app']);
    expect(s.list.length).toBeGreaterThanOrEqual(rows);
    await port.dispatch({ opId: op(), kind: 'checkItem', itemId: openRow(s).id, packs: openRow(s).packs });
    expect(port.getSnapshot().listOutOfDate).toBe(false);
  });

  it('builds a week', async () => {
    const { port } = open();
    const s = port.getSnapshot();
    const weekStart = plan(s).weekStart;
    const input = { ...emptyInput(s), weekStart, shoppingDay: weekStart };
    const result = await port.build(input, new AbortController().signal);
    expect(['plan' in result, 'closest' in result]).toContain(true);
  });
});

function emptyInput(s: Snapshot) {
  return {
    id: 'next',
    people: s.planningPeople,
    recipes: s.recipes,
    ingredients: s.ingredients,
    today,
    open: [],
    stock: [],
    seed: 1,
    freezerGrams: 1500,
    cookDays: 5,
    keep: { batches: [], meals: [] },
    recentRecipes: [],
    guests: [],
    timeLimits: {},
    ratings: {},
  };
}

describe('the real port alone', () => {
  const real = ports['real port']!;

  /** A week of the built-in dishes, built and saved as the screens do it. */
  async function built(): Promise<Under> {
    const store = openStore(setupOf('noPlan', today), today);
    const port = createRealPort(store, { today: () => today });
    const s = port.getSnapshot();
    const input = weekInput(s, today, weekStartOf(today, 6));
    const result = await port.build(input, new AbortController().signal);
    const made = 'plan' in result ? result.plan : result.closest;
    await port.dispatch({ opId: op(), kind: 'savePlan', plan: made, chains: [] });
    return { store, port };
  }

  it('shows amounts that add up after both phones added guests, and stores what is cooked', async () => {
    const { port, store } = await built();
    const before = plan(port.getSnapshot());
    const meal = before.meals.find((m) => m.date > today && m.slot === 'dinner' && m.kind === 'batch')!;
    const patch = { planId: before.id, date: meal.date, slot: 'dinner', batchId: meal.batchId!, servings: 2 };
    store.receive([{ table: 'guest_meals', patch }]);
    await settled();
    const s = port.getSnapshot();
    const wrong = (of: WeekPlan) =>
      validateWeek(of, s.planningPeople, s.recipes, s.ingredients, { today, from: today, open: [] })
        .filter((p) => p.severity === 'error' && p.code === 'sharesWrong')
        .map((p) => p.batchId);
    const stored = () => store.snapshot().plans[0]!;
    const scale = (of: WeekPlan) => of.batches.find((b) => b.id === meal.batchId)!.scale;
    expect(wrong(stored())).not.toEqual([]);
    expect(wrong(plan(s))).toEqual([]);
    expect(scale(plan(s))).toBeGreaterThan(scale(stored()));
    // What is cooked is what was shown: then it is stored.
    const batches = cookUses(plan(s), [meal.batchId!], [], s.stock, s.recipes, s.ingredients, today);
    const logs = [{ batchId: meal.batchId!, group: '', netGrams: 1500, potId: null, cookedOn: today }];
    await port.dispatch({ opId: op(), kind: 'cookBatch', batches, logs });
    expect(scale(stored())).toBeCloseTo(scale(plan(s)), 6);
    expect(wrong(stored())).toEqual([]);
  });

  it('changes no plan by itself when a target changes', async () => {
    const { port } = await built();
    const was = plan(port.getSnapshot());
    await port.dispatch({ opId: op(), kind: 'savePerson', id: 'person-a', patch: { dailyKcal: 1600 } });
    const s = port.getSnapshot();
    expect(plan(s)).toEqual(was);
    expect(s.problems[was.id]!.map((p) => p.code)).toContain('dayOver');
  });

  it('stores nothing of a shown pot that is another one by now', async () => {
    const { port, store } = await built();
    const stored = () => store.snapshot().plans[0]!;
    const { id: planId, batches, meals } = plan(port.getSnapshot());
    const [first, second] = batches.filter((b) => !b.cooked);
    const of = (id: string) => meals.filter((m) => m.batchId === id);
    const cookNone = { opId: '', kind: 'cookBatch' as const, batches: [], logs: [] };
    const was = store.snapshot().plans;
    // The other phone swapped its dish, or gave one of its meals another pot.
    const otherDish = { planId, batch: { ...first!, recipeId: 'another', scale: 9 }, meals: of(first!.id) };
    const moved = { planId, batch: second!, meals: of(first!.id).map((m) => ({ ...m, share: 0.5 })) };
    await applyChange(store, { ...cookNone, opId: op() }, today, invented, [otherDish, moved]);
    expect(stored()).toEqual(was[0]);
    await applyChange(store, { ...cookNone, opId: op() }, today, invented, [
      { planId, batch: { ...first!, scale: 9 }, meals: of(first!.id) },
    ]);
    expect(stored().batches.find((b) => b.id === first!.id)!.scale).toBe(9);
  });

  it('names the dish it does not know among the problems of the week', async () => {
    const { port, store } = real();
    const batch = uncooked(port.getSnapshot());
    store.receive([{ table: 'batches', id: batch.id, patch: { recipeId: 'from-a-newer-app' } }]);
    await settled();
    const s = port.getSnapshot();
    expect(s.problems[plan(s).id]!.map((p) => p.code)).toContain('unknownId');
  });

  it('stores every later pot as it is shown and listed, when the answer is given and taken back', async () => {
    const under = real();
    const { port } = under;
    await port.dispatch(lactoseFree(true));
    expect(later(port.getSnapshot()).length).toBeGreaterThan(0);
    for (const batch of later(port.getSnapshot())) expect(batch.swaps).toEqual({ yoghurt: LATER });
    expect(toBuy(port.getSnapshot())).toContain(LATER);
    for (const batch of withYoghurt(port.getSnapshot()).filter((b) => b.cooked))
      expect(batch.swaps).toBeUndefined();
    alike(under);

    await port.dispatch(lactoseFree(false));
    expect(under.store.snapshot().profiles.find((p) => p.personId === 'person-a')!.milk).toBe('all');
    for (const batch of later(port.getSnapshot())) expect(batch.swaps).toBeUndefined();
    expect(toBuy(port.getSnapshot())).not.toContain(LATER);
    expect(port.getSnapshot().ask).toEqual([]);
    alike(under);
  });

  it.each(['switched off again', 'undone'])(
    'gives a pot on its day what was listed last: the answer %s after the week was saved',
    async (how) => {
      const under = real();
      const { port, store } = under;
      const given = lactoseFree(true);
      await port.dispatch(given);
      await port.dispatch(saveWeek(port.getSnapshot()));
      const { id, cookDate } = later(port.getSnapshot())[0]!;
      await port.dispatch(
        how === 'undone' ? { opId: op(), kind: 'undo', of: given.opId } : lactoseFree(false),
      );

      const then = createRealPort(store, { today: () => cookDate, catalogue: invented });
      const pot = () => plan(then.getSnapshot()).batches.find((b) => b.id === id)!;
      expect(pot().swaps).toBeUndefined();
      expect(then.getSnapshot().ask).toEqual([]);
      // Given again on that day: the pot may hold ordinary yoghurt by now, so it is asked about.
      await then.dispatch(lactoseFree(true));
      expect(pot().swaps).toBeUndefined();
      expect(then.getSnapshot().ask).toContainEqual({ batchId: id, foods: ['yoghurt'] });
      expect(then.getSnapshot().problems[plan(then.getSnapshot()).id]!.map((p) => p.code)).toContain(
        'lactose',
      );
    },
  );

  it('saves a week with what its pots need then, so that one Undo takes both back', async () => {
    const under = real();
    const { port, store } = under;
    await port.dispatch(lactoseFree(true));
    const s = port.getSnapshot();
    const { id } = later(s)[0]!;
    // Person A eats out of that pot no more, and it is made smaller; it is passed as shown before.
    const batches = plan(s).batches.map((b) => (b.id === id ? { ...b, scale: b.scale / 2 } : b));
    const meals = plan(s).meals.map(({ personId, date, slot, ...meal }) =>
      personId === 'person-a' && meal.batchId === id
        ? { personId, date, slot, kind: 'eatenOut' as const }
        : { personId, date, slot, ...meal },
    );
    const change: Change = { opId: op(), kind: 'savePlan', plan: { ...plan(s), batches, meals }, chains: [] };
    await port.dispatch(change);
    expect(storedPot(store, id).swaps).toBeUndefined();
    alike(under);
    await port.dispatch({ opId: op(), kind: 'undo', of: change.opId });
    expect(storedPot(store, id).swaps).toEqual({ yoghurt: LATER });
    alike(under);
  });

  it('keeps a pot that is due with what it has, also when the answer is taken back', async () => {
    const { port, store } = real();
    await port.dispatch(lactoseFree(true));
    const { id, cookDate } = later(port.getSnapshot())[0]!;
    const before = storedPot(store, id);
    const then = createRealPort(store, { today: () => cookDate, catalogue: invented });
    await then.dispatch(lactoseFree(false));
    expect(storedPot(store, id)).toEqual(before);
  });

  it('stores what a pot cooked before its day used: as listed, or the ordinary food if said so', async () => {
    const under = real();
    const { port, store } = under;
    await port.dispatch(lactoseFree(true));
    const [first, second] = later(port.getSnapshot());
    const cook = (batchId: string, swaps?: Record<string, Record<string, string>>): Change => {
      const logs = [{ batchId, group: '', netGrams: 1, potId: null, cookedOn: today }];
      return {
        opId: op(),
        kind: 'cookBatch',
        batches: [{ batchId, uses: [] }],
        logs,
        ...(swaps && { swaps }),
      };
    };
    await port.dispatch(cook(first!.id));
    expect(storedPot(store, first!.id).swaps).toEqual({ yoghurt: LATER });
    await port.dispatch(cook(second!.id, { [second!.id]: {} }));
    expect(storedPot(store, second!.id).swaps).toBeUndefined();
    alike(under);
  });

  it('stores "no milk at all" as the answer about milk, and leaves it where something else is saved', async () => {
    const { port, store } = real();
    const answer = () => store.snapshot().profiles.find((p) => p.personId === 'person-a')!.milk;
    const labels = () => personA(port.getSnapshot()).excludedLabels;
    const save = (patch: Extract<Change, { kind: 'savePerson' }>['patch']) =>
      port.dispatch({ opId: op(), kind: 'savePerson', id: 'person-a', patch });
    await save({ excludedLabels: ['lactose', 'pork'] });
    expect([answer(), labels()]).toEqual(['none', ['lactose', 'pork']]);
    await save({ dailyKcal: 2100 });
    await save({ excludedLabels: ['lactose'] });
    expect([answer(), labels()]).toEqual(['none', ['lactose']]);
    // Lactose-free instead: the label goes with it.
    await save({ lactoseFree: { fine: ['butter'] } });
    expect([answer(), labels(), personA(port.getSnapshot()).lactoseFree]).toEqual([
      'lactoseFree',
      [],
      { fine: ['butter'] },
    ]);
    await save({ excludedLabels: ['lactose'] });
    expect([answer(), personA(port.getSnapshot()).lactoseFree]).toEqual(['none', undefined]);
    await save({ excludedLabels: [] });
    expect([answer(), labels()]).toEqual([undefined, []]);
    const off = { opId: op(), kind: 'setLabel', personId: 'person-a', label: 'lactose', on: false } as const;
    await save({ lactoseFree: { fine: [] } });
    // Nothing to take back where the label is not ticked.
    await port.dispatch(off);
    expect(answer()).toBe('lactoseFree');
    await port.dispatch({
      opId: op(),
      kind: 'setAvoid',
      personId: 'person-a',
      set: [],
      clear: [],
      label: 'lactose',
    });
    expect([answer(), labels()]).toEqual(['none', ['lactose']]);
    await port.dispatch({ ...off, opId: op() });
    expect([answer(), labels()]).toEqual([undefined, []]);
  });

  it('does not show or untick a label row about milk from before', async () => {
    const { port, store } = real();
    const row = { personId: 'person-a', kind: 'label' as const, ref: 'lactose' };
    await store.edit(op(), (tx) => tx.put('exclusions', row, {}));
    expect(personA(port.getSnapshot()).excludedLabels).toEqual([]);
  });

  it('does not write the list again when a sync brought nothing that people entered', async () => {
    const { port, store } = real();
    const row = openRow(port.getSnapshot());
    await port.dispatch({ opId: op(), kind: 'savePot', id: 'pot-y', patch: { name: 'Pan' } });
    const edit = vi.spyOn(store, 'edit');
    // The other phone calculates otherwise, say another version of the app.
    store.receive([{ table: 'list_items', id: row.id, patch: { neededG: 1 } }]);
    await settled();
    expect(edit).not.toHaveBeenCalled();
    store.receive([{ table: 'list_items', id: row.id, patch: { checked: true } }]);
    await settled();
    expect(edit).toHaveBeenCalledOnce();
    const shop = port.getSnapshot().shops[0]!;
    store.receive([{ table: 'chains', patch: { slug: shop.chain, enabled: !shop.isOn } }]);
    await settled();
    expect(edit).toHaveBeenCalledTimes(2);
  });

  it('tries a list that could not be written again, with the next sync and later that day', async () => {
    const store = openStore(setupOf('week', today), today);
    const port = createRealPort(store, { today: () => today, catalogue: invented });
    const row = openRow(port.getSnapshot());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const full = new Error('No space left');
    const edit = vi.spyOn(store, 'edit').mockRejectedValueOnce(full).mockRejectedValueOnce(full);
    store.receive([{ table: 'list_items', id: row.id, patch: { checked: true } }]);
    await settled();
    expect(port.getSnapshot().listOutOfDate).toBe(true);
    // Nothing that people entered.
    store.receive([{ table: 'list_items', id: row.id, patch: { neededG: 1 } }]);
    await settled();
    expect(edit).toHaveBeenCalledTimes(2);
    await port.renew();
    expect(edit).toHaveBeenCalledTimes(3);
    expect(port.getSnapshot().listOutOfDate).toBe(false);
    await port.renew();
    expect(edit).toHaveBeenCalledTimes(3);
  });

  it('derives once after the first sync of a session, even if that brought nothing', async () => {
    const store = openStore(setupOf('week', today), today);
    let lastSync: string | null = null;
    let tell = () => {};
    const state = () => ({ ...store.state(), lastSync });
    const sync: Sync = { ...store, state, onState: (cb) => ((tell = () => cb(state())), () => {}) };
    const edit = vi.spyOn(sync, 'edit');
    createRealPort(sync, { today: () => today, catalogue: invented });
    tell();
    await settled();
    expect(edit).not.toHaveBeenCalled();
    lastSync = `${today}T12:00:00Z`;
    tell();
    tell();
    await settled();
    expect(edit).toHaveBeenCalledOnce();
  });

  it('keeps the snapshot until something changes, and a new day is a change', () => {
    let day: string = today;
    const store = openStore(setupOf('week', today), today);
    const port = createRealPort(store, { today: () => day, catalogue: invented });
    const first = port.getSnapshot();
    expect(port.getSnapshot()).toBe(first);
    day = '2027-01-07';
    expect(port.getSnapshot()).not.toBe(first);
    expect(port.getSnapshot()).toBe(port.getSnapshot());
  });

  it('keeps what a change did not touch, so that screens and the calculation are spared', async () => {
    const { port } = real();
    const was = port.getSnapshot();
    await port.dispatch({
      opId: op(),
      kind: 'checkItem',
      itemId: openRow(was).id,
      packs: openRow(was).packs,
    });
    const is = port.getSnapshot();
    expect(is.list).not.toBe(was.list);
    for (const field of ['plans', 'problems', 'stock', 'allocation', 'planningPeople'] as const)
      expect(is[field], field).toBe(was[field]);
  });

  it('has the built-in foods and recipes if given none', () => {
    const port = createRealPort(openStore(setupOf('noPlan', today), today), { today: () => today });
    const { recipes, ingredients } = port.getSnapshot();
    expect(recipes.size).toBeGreaterThan(50);
    expect(ingredients.size).toBeGreaterThan(150);
  });

  it('passes the account calls on', async () => {
    const store = openStore(setupOf('week', today), today);
    const calls = {
      signIn: ['name', 'secret', true],
      claimPerson: ['person-a'],
      changePassword: ['old', 'new'],
      signOut: [{ discardUnsent: true }],
      setShare: [true],
      keepWeightHere: [false],
      exportAll: [],
      exportOwn: [],
      deleteAll: ['secret'],
      settleWipe: ['secret', 'old'],
      lookupBarcode: ['4000000000000'],
    } as const;
    const spies = Object.keys(calls).map((name) => vi.spyOn(store, name as 'exportAll'));
    const port = createRealPort(store, { today: () => today, catalogue: invented });
    for (const [at, [name, args]] of Object.entries(calls).entries()) {
      await (port[name as keyof AppPort] as (...a: unknown[]) => unknown)(...args);
      expect(spies[at], name).toHaveBeenCalledWith(...args);
    }
  });
});
