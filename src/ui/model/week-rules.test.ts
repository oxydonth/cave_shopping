// The rules behind the week page: the main button, what is eaten every day, what a
// person chose for a new week, and the sentence of each problem.
import { describe, expect, it } from 'vitest';
import type { Problem, WeekInput } from '../../domain/types.ts';
import { createFakePort, FAKE_TODAY, type Scenario } from '../fake/index.tsx';
import type { Snapshot } from '../port.ts';
import { problemText } from '../week/problemText.ts';
import { usualKeep, withChoices } from './buildChoices.ts';
import { weekInput } from '../week/index.ts';
import { mainAction } from './mainAction.ts';
import { planAt } from './plans.ts';
import { bySwapOrder, swapCandidates, type SwapCandidate } from './swapCandidates.ts';
import { dayRows, dayTotals } from './weekView.ts';

const snapshot = (scenario: Scenario = 'week') => createFakePort(scenario).getSnapshot();
const s = snapshot();
const plan = planAt(s, FAKE_TODAY)!;
const action = (of: Snapshot) => mainAction(of, planAt(of, FAKE_TODAY), FAKE_TODAY);
const cookedToday = (of: Snapshot): Snapshot => ({
  ...of,
  plans: of.plans.map((p) => ({ ...p, batches: p.batches.map((b) => ({ ...b, cooked: true })) })),
});

describe('the main button', () => {
  it('takes the first rule that holds', () => {
    expect(action(snapshot('noPlan'))).toEqual({ kind: 'build' });
    expect(action(snapshot('shoppingDay'))).toEqual({ kind: 'shop' });
    // Today's uncooked dish that takes longest.
    expect(action(s)).toMatchObject({ kind: 'cook', recipeId: 'barley-risotto' });
    expect(action(cookedToday(s))).toMatchObject({ kind: 'portions' });
    expect(action({ ...s, plans: s.plans.map((p) => ({ ...p, meals: [] })) })).toBeNull();
  });
});

describe('a day', () => {
  it('puts the signed-in person first and adds up what each eats', () => {
    const rows = dayRows(s, plan, FAKE_TODAY);
    expect(rows.map((r) => r.slot)).toEqual(['breakfast', 'lunch', 'dinner']);
    expect(rows[0]!.people.map((p) => p.id)).toEqual(['person-a', 'person-b']);
    const [first] = dayTotals(s, plan, FAKE_TODAY);
    expect(first!.kcal).toBeCloseTo(rows.reduce((a, r) => a + r.people[0]!.kcal, 0));
    expect(first!.off).toBeCloseTo(first!.kcal - 2150);
  });

  it('weighs the plate once the pots are weighed', () => {
    const batchId = plan.meals.find((m) => m.date === FAKE_TODAY && m.slot === 'dinner')!.batchId!;
    const log = { batchId, group: null, cookedOn: FAKE_TODAY, netGrams: 1000, potId: null };
    const weighed = cookedToday({ ...s, cookLogs: [log] });
    const dinner = dayRows(weighed, planAt(weighed, FAKE_TODAY)!, FAKE_TODAY).at(-1)!;
    // The cheese on the plate is on top of the share of the pot.
    expect(dinner.people[0]!.grams).toBeGreaterThan(550);
    expect(dayRows(s, plan, FAKE_TODAY).at(-1)!.people[0]!.grams).toBeUndefined();
  });
});

describe('what is eaten every day', () => {
  const porridge = (servings: number) => ({ breakfast: { recipeId: 'porridge', servings } });
  const input = (a = 1, b = 1): WeekInput => {
    const base = weekInput(s, FAKE_TODAY, '2027-01-10');
    const people = base.people.map((p, n) => ({ ...p, usual: porridge(n ? b : a) }));
    return { ...base, people };
  };
  const none = { batches: [], meals: [] };

  it('is one batch a day with fixed amounts, shared', () => {
    const keep = usualKeep(input(1.5, 0.5), FAKE_TODAY, none);
    // The server takes no other id.
    for (const { id } of keep.batches) expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(keep.batches).toHaveLength(7);
    expect(keep.batches[0]).toMatchObject({ recipeId: 'porridge', scale: 1, cookDate: '2027-01-10' });
    expect(keep.meals.slice(0, 2).map((m) => m.share)).toEqual([0.75, 0.25]);
  });

  it('gives way to a meal out and to guests, and starts today', () => {
    const out = new Set(['person-a|2027-01-10|breakfast']);
    const chosen = withChoices(input(), null, FAKE_TODAY, { out, stay: new Set(), freezerFull: false });
    const there = chosen.keep.meals.filter((m) => m.date === '2027-01-10' && m.slot === 'breakfast');
    expect(there.map((m) => [m.personId, m.kind])).toEqual([
      ['person-a', 'eatenOut'],
      ['person-b', 'batch'],
    ]);
    const guests = [{ date: '2027-01-10', slot: 'breakfast' as const, batchId: '', servings: 1 }];
    expect(usualKeep({ ...input(), guests }, FAKE_TODAY, none).batches).toHaveLength(6);
    const current = { ...input(), weekStart: plan.weekStart };
    expect(usualKeep(current, FAKE_TODAY, none).batches.map((b) => b.cookDate)).toHaveLength(4);
  });

  it('is not planned once it no longer fits', () => {
    const base = input();
    const people = base.people.map((p) => ({ ...p, excludedLabels: ['nuts' as const, 'gluten' as const] }));
    expect(usualKeep({ ...base, people }, FAKE_TODAY, none).batches).toHaveLength(0);
  });
});

describe('the order of swaps', () => {
  const candidate = (recipeId: string, change: number, missing = 0, off = 0) => ({
    recipeId,
    missing,
    off: Array.from({ length: off }, () => ({ code: 'repeated' as const, severity: 'error' as const })),
    kcalChange: { 'person-a': change, 'person-b': -change / 2 },
  });
  const order = (...all: ReturnType<typeof candidate>[]) =>
    all
      .sort((a, b) => bySwapOrder(a as unknown as SwapCandidate, b as unknown as SwapCandidate))
      .map((c) => c.recipeId);

  it('puts the smallest change in calories first, up or down', () => {
    expect(order(candidate('a', 200), candidate('b', -20), candidate('c', 80))).toEqual(['b', 'c', 'a']);
  });

  it('looks first at the catch, then at what is missing', () => {
    expect(order(candidate('a', 0, 0, 1), candidate('b', 300, 3), candidate('c', 400, 1))).toEqual([
      'c',
      'b',
      'a',
    ]);
  });

  it('is the order of what is offered', () => {
    const { candidates } = swapCandidates({
      snapshot: s,
      plan,
      mealKey: `person-a|${FAKE_TODAY}|dinner`,
      today: FAKE_TODAY,
    });
    expect(candidates.map((c) => c.recipeId)).toEqual(
      [...candidates].sort(bySwapOrder).map((c) => c.recipeId),
    );
  });
});

describe('somebody home again', () => {
  const key = `person-a|${FAKE_TODAY}|dinner`;
  const out = {
    ...plan,
    meals: plan.meals.map((m) =>
      m.personId === 'person-a' && m.date === FAKE_TODAY && m.slot === 'dinner'
        ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' as const }
        : m,
    ),
  };
  const first = (stock: Snapshot['stock'], cooked = false) => {
    const batches = out.batches.map((b) => ({ ...b, ...(cooked && { cooked }) }));
    const week = { ...out, batches };
    const of = { ...s, stock, plans: s.plans.map((p) => (p.id === plan.id ? week : p)) };
    return swapCandidates({ snapshot: of, plan: week, mealKey: key, today: FAKE_TODAY }).candidates[0]!;
  };

  it('is told what the shared pot lacks at home, and what of it is there', () => {
    const bare = first([]);
    expect(bare.joins).toBe('person-b');
    expect(bare.missing).toBeGreaterThan(0);
    expect(bare.atHome).toEqual([]);
    const items = s.recipes.get(bare.recipeId)!.items;
    const full = items.map((i, n) => ({
      id: `lot-${n}`,
      ingredientId: i.ingredientId,
      grams: 50_000,
      place: 'cupboard' as const,
      level: 'exact' as const,
      opened: false,
      useBy: null,
    }));
    expect(first(full).missing).toBe(0);
    expect(first(full).atHome.length).toBeGreaterThan(0);
    // A cooked dish is there, whatever the cupboard holds.
    expect(first([], true).missing).toBe(0);
  });
});

describe('swap candidates', () => {
  const key = `person-a|${FAKE_TODAY}|dinner`;
  const swaps = (of: Snapshot) => swapCandidates({ snapshot: of, plan, mealKey: key, today: FAKE_TODAY });

  it('leaves out what takes longer than the day allows, and says so', () => {
    const limited = { ...s, settings: { ...s.settings, timeLimits: { 3: 40 } } };
    const { candidates, others } = swaps(limited);
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) expect(c.minutes).toBeLessThanOrEqual(40);
    expect(others).toContainEqual({ recipeId: 'ash', because: [], overTime: 90 });
  });

  it('offers no dish that would not keep until a later meal', () => {
    const later = plan.meals.map((m) =>
      m.date === '2027-01-07' && m.slot === 'lunch'
        ? { ...m, batchId: plan.meals.find((o) => o.date === FAKE_TODAY && o.slot === 'dinner')!.batchId! }
        : m,
    );
    const { candidates, others } = swapCandidates({
      snapshot: s,
      plan: { ...plan, meals: later },
      mealKey: key,
      today: FAKE_TODAY,
    });
    expect(candidates.map((c) => c.recipeId)).not.toContain('trout-fennel');
    expect(others).toContainEqual({ recipeId: 'trout-fennel', because: [], keeps: 0 });
  });

  it('offers a dish that is in the week already only if there is no other, and says so', () => {
    // The invented week holds nearly every dish: each choice repeats one.
    const without = swaps(s).candidates;
    expect(without.length).toBeGreaterThan(0);
    for (const c of without) expect(c.off.length).toBeGreaterThan(0);

    const pot = s.recipes.get('barley-risotto')!;
    const recipes = new Map(s.recipes).set('new-pot', { ...pot, id: 'new-pot' });
    const changed = {
      ...plan,
      batches: plan.batches.map((b) => (b.recipeId === 'barley-risotto' ? { ...b, recipeId: 'ash' } : b)),
    };
    const { candidates, others } = swapCandidates({
      snapshot: { ...s, recipes },
      plan: changed,
      mealKey: key,
      today: FAKE_TODAY,
    });
    expect(candidates.map((c) => c.recipeId)).toContain('new-pot');
    for (const c of candidates) expect(c.off).toEqual([]);
    expect(others.some((o) => o.problem?.code === 'repeated')).toBe(true);
  });

  it('counts two versions of one dish once', () => {
    const ash = s.recipes.get('ash')!;
    const recipes = new Map(s.recipes).set('ash-2', { ...ash, id: 'ash-2', rootId: 'ash' });
    const found = swaps({ ...s, recipes }).candidates.filter((c) => c.recipeId.startsWith('ash'));
    expect(found).toHaveLength(1);
  });
});

describe('problems as sentences', () => {
  const say = (problem: Omit<Problem, 'severity'>) => problemText({ severity: 'warning', ...problem }, s);

  it('names the day, the person and the food', () => {
    expect(say({ code: 'missingMeal', date: '2027-01-07', slot: 'lunch' })).toMatch(/Thursday.*lunch.*open/);
    expect(say({ code: 'dayOver', date: '2027-01-07', personId: 'person-a', actual: 2500 })).toMatch(
      /Robin.*Thursday.*2,500.*above/,
    );
    expect(
      say({ code: 'proteinLow', date: '2027-01-07', personId: 'person-b', actual: 40, limit: 72 }),
    ).toMatch(/Kim.*40.*72/);
    expect(say({ code: 'freezerFull' })).toMatch(/freezer/);
    expect(say({ code: 'unheardOf', date: '2027-01-07' })).toMatch(/does not fit on .*Thursday/);
  });

  it('never names a day on which the shops are closed', () => {
    // Sunday, 10 January: bought on Saturday.
    expect(say({ code: 'buyOnDay', date: '2027-01-10', ingredientId: 'parsley' })).toMatch(
      /Petersilie|Parsley.*Sunday.*Buy it on .*Saturday/,
    );
  });
});
