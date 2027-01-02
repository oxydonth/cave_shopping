// Eating out and skipping (WP-6), on the fake port. `eatOut` is the real one, called here
// instead of in the planner's worker; a few tests give it fixed answers.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Id, Problem, Slot, WeekPlan } from '../../domain/types.ts';
import { eatOut } from '../../logic/eatOut.ts';
import { recipeLabels } from '../../logic/fit.ts';
import { ingredients } from '../../data/ingredients/index.ts';
import { formatKcal } from '../../i18n/format.ts';
import { hideBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort, type Scenario } from '../fake/index.tsx';
import '../list/routes.tsx';
import { askedToFreeze, toWrites } from '../model/inventory.ts';
import { allowedFor, type EatOutOption } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { planEatOut } from '../planner/client.ts';
import type { EatOutArgs } from '../planner/worker.ts';
import { PortProvider, type Change } from '../port.ts';
import { routes } from '../week/routes.tsx';
import { context, setChanging } from './meals.ts';

vi.mock('../planner/client.ts', () => ({
  preparePlanner: () => {},
  prepareEatOut: () => {},
  planWeek: vi.fn(),
  planEatOut: vi.fn(),
}));

const planner = vi.mocked(planEatOut);
/** A name without the marks that keep a filled-in word's direction. */
const plain = (text: string) => (name: string) => name.replace(/[\u2066-\u2069]/g, '') === text;
const real = (args: EatOutArgs) => Promise.resolve(eatOut(...args));

beforeEach(() => void planner.mockReset().mockImplementation(real));
afterEach(() => {
  cleanup();
  hideBar();
  setChanging(false);
});

function open(scenario: Scenario = 'week', port: FakePort = createFakePort(scenario)) {
  const router = createMemoryRouter(routes, { initialEntries: ['/week'] });
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={router} />
    </PortProvider>,
  );
  return { port, router, user: userEvent.setup() };
}

const thisWeek = (port: FakePort) => planAt(port.getSnapshot(), FAKE_TODAY)!;
const mealOf = (plan: WeekPlan, person: Id, slot: Slot, date = FAKE_TODAY) =>
  plan.meals.find((m) => m.personId === person && m.date === date && m.slot === slot)!;
const section = () => document.querySelector<HTMLElement>(`section[data-date="${FAKE_TODAY}"]`)!;
const today = () => within(section());
const dialog = () => within(screen.getByRole('dialog'));
const bar = () =>
  screen
    .getAllByRole('status')
    .map((one) => one.textContent)
    .join(' ');
const inBar = (name: string) =>
  within(screen.getAllByRole('status').find((one) => one.textContent)!).getByRole('button', { name });
const saves = (port: FakePort) =>
  port.changes.filter((c): c is Change & { kind: 'savePlan' } => c.kind === 'savePlan');
/** Rows in any order, without what the store stamps. */
const asStored = (port: FakePort) => {
  const plan = thisWeek(port);
  const sorted = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).sort();
  return {
    batches: sorted(plan.batches),
    meals: sorted(plan.meals),
    guests: sorted(plan.guests),
    list: sorted(port.getSnapshot().list),
  };
};
const tickAll = async (port: FakePort) => {
  for (const row of port.getSnapshot().list.filter((r) => r.weekPlanId === thisWeek(port).id && !r.finished))
    await port.dispatch({ opId: `tick-${row.id}`, kind: 'checkItem', itemId: row.id, packs: row.packs });
  port.changes.length = 0;
};
/** The list as the app keeps it, before anything is tapped. */
async function listed(scenario: Scenario = 'week') {
  const port = createFakePort(scenario);
  await port.dispatch({ opId: 'first', kind: 'saveSettings', patch: {} });
  port.changes.length = 0;
  return port;
}
/** "Eat out" in today's header, then one cell. */
async function tapCell(user: ReturnType<typeof userEvent.setup>, cell: string) {
  await user.click(today().getByRole('button', { name: 'Eat out' }));
  await user.click(dialog().getByRole('button', { name: plain(cell) }));
  await act(() => new Promise((done) => setTimeout(done)));
}

describe('the grid', () => {
  it.each(['Dinner', 'Whole day'])(
    '%s out in two taps, for one or both, before and after shopping',
    async (meal) => {
      for (const shopped of [false, true]) {
        for (const [name, who] of [
          ['Robin', ['person-a']],
          ['Kim', ['person-b']],
          ['Both', ['person-a', 'person-b']],
        ] as const) {
          const port = await listed();
          if (shopped) await tickAll(port);
          const { user } = open('week', port);
          await tapCell(user, `${meal}, ${name}, eat out`);
          const slots: Slot[] = meal === 'Dinner' ? ['dinner'] : ['breakfast', 'lunch', 'dinner'];
          for (const person of who)
            for (const slot of slots) expect(mealOf(thisWeek(port), person, slot).kind).toBe('eatenOut');
          expect(saves(port)).toHaveLength(1);
          expect(screen.queryByRole('dialog')).toBeNull();
          expect(inBar('Change')).toBeTruthy();
          expect(inBar('Undo')).toBeTruthy();
          cleanup();
          hideBar();
        }
      }
    },
  );

  it('starts on "Eat out" each time and skips after the switch', async () => {
    const { port, user } = open('week', await listed());
    await user.click(today().getByRole('button', { name: 'Eat out' }));
    await user.click(dialog().getByRole('radio', { name: 'Skip' }));
    await user.click(dialog().getByRole('button', { name: plain('Lunch, Kim, skip') }));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(mealOf(thisWeek(port), 'person-b', 'lunch').kind).toBe('skipped');
    expect(mealOf(thisWeek(port), 'person-a', 'lunch').kind).toBe('batch');
    await user.click(today().getByRole('button', { name: 'Eat out' }));
    expect((dialog().getByRole('radio', { name: 'Eat out' }) as HTMLInputElement).checked).toBe(true);
  });

  it('opens the meal of a cell that is set already, and has no row nobody eats', async () => {
    const { port, user } = open('week', await listed());
    await tapCell(user, 'Dinner, Both, eat out');
    await user.click(today().getByRole('button', { name: 'Eat out' }));
    expect(dialog().queryByRole('rowheader', { name: 'Snack' })).toBeNull();
    await user.click(dialog().getByRole('button', { name: plain('Dinner, Both, already set: open') }));
    expect(dialog().getByRole('button', { name: 'Eat at home after all' })).toBeTruthy();
    expect(saves(port)).toHaveLength(1);
  });

  it('makes a meal out of the planner your own in the same two taps', async () => {
    const port = await listed();
    const plan = thisWeek(port);
    const meals = plan.meals.map((m) =>
      m.date === FAKE_TODAY && m.slot === 'dinner'
        ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' as const, share: 0 }
        : m,
    );
    await port.dispatch({ opId: 'closed', kind: 'savePlan', plan: { ...plan, meals }, chains: [] });
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    const own = mealOf(thisWeek(port), 'person-a', 'dinner');
    expect(own.kind).toBe('eatenOut');
    expect(own.share).toBeUndefined();
    expect(bar()).toContain('Noted: eating out.');
  });

  it('is offered on closed days too, but not on past ones', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: /Earlier days/ }));
    for (const one of document.querySelectorAll<HTMLElement>('section[data-date]'))
      expect(!!within(one).queryByRole('button', { name: 'Eat out' })).toBe(one.dataset.date! >= FAKE_TODAY);
  });
});

describe('the meal sheet', () => {
  it('takes one dish out in one tap, also a cooked one', async () => {
    const port = await listed();
    const { batchId } = mealOf(thisWeek(port), 'person-a', 'dinner');
    await port.dispatch({
      opId: 'cooked',
      kind: 'cookBatch',
      batches: [{ batchId: batchId!, uses: [] }],
      logs: [{ batchId: batchId!, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null }],
    });
    const { user } = open('week', port);
    await user.click(today().getByRole('button', { name: /^Dinner/ }));
    await user.click(dialog().getByRole('button', { name: plain('Eat out: Kim') }));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(mealOf(thisWeek(port), 'person-b', 'dinner').kind).toBe('eatenOut');
    expect(mealOf(thisWeek(port), 'person-a', 'dinner').kind).toBe('batch');
  });

  it('offers a meal that is out only the estimate and "Eat at home after all", for all who are out', async () => {
    const { port, router, user } = open('week', await listed());
    await tapCell(user, 'Dinner, Both, eat out');
    // Another change since: the other answers are gone.
    await act(() =>
      port.remote({
        opId: 'far',
        kind: 'savePlan',
        plan: {
          ...thisWeek(port),
          guests: [],
          meals: thisWeek(port).meals.filter((m) => m.date !== '2027-01-09'),
        },
        chains: [],
      }),
    );
    await user.click(today().getByRole('button', { name: /^Dinner/ }));
    expect(dialog().queryByRole('button', { name: 'Change' })).toBeNull();
    expect(dialog().queryByRole('button', { name: /^Eat out:/ })).toBeNull();
    await user.click(dialog().getByRole('button', { name: /Large/ }));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(mealOf(thisWeek(port), 'person-a', 'dinner').kcalAssumed).toBeGreaterThan(0);
    await user.click(today().getByRole('button', { name: /^Dinner/ }));
    expect(dialog().getByRole('button', { name: /Large/ }).getAttribute('aria-pressed')).toBe('true');
    await user.click(dialog().getByRole('button', { name: 'Eat at home after all' }));
    expect(router.state.location.pathname).toBe('/week/swap');
    await user.click(screen.getAllByRole('list')[0]!.querySelector('button')!);
    expect(mealOf(thisWeek(port), 'person-a', 'dinner').kind).toBe('batch');
    expect(mealOf(thisWeek(port), 'person-b', 'dinner').kind).toBe('batch');
  });
});

/** One answer as fixed: the dish of today's dinner, moved as `move` says. */
function fixed(move: NonNullable<EatOutOption['move']>, problems: Problem[] = []) {
  return ([plan, who, date]: EatOutArgs): Promise<{ options: EatOutOption[] }> => {
    const { batchId } = mealOf(plan, who[0]!, 'dinner', date);
    const meals = plan.meals.map((m) =>
      m.date === date && m.slot === 'dinner'
        ? { personId: m.personId, date, slot: m.slot, kind: 'eatenOut' as const }
        : m,
    );
    // A later day has its dinner.
    if (move === 'later' && plan.batches.find((b) => b.id === batchId)!.cooked) {
      const at = meals.findIndex(
        (m) => m.date === '2027-01-08' && m.slot === 'dinner' && m.personId === who[0],
      );
      meals[at] = { ...meals[at]!, batchId: batchId! };
    }
    const { cooked } = plan.batches.find((b) => b.id === batchId)!;
    // What is not cooked leaves the week when its food is frozen or dropped.
    const leaves = !cooked && (move === 'freeze' || move === 'drop');
    const batches = plan.batches.flatMap((b) => {
      if (b.id !== batchId) return [b];
      if (leaves) return [];
      if (move === 'later' && !cooked) return [{ ...b, cookDate: '2027-01-08' }];
      return [move === 'smaller' ? { ...b, scale: b.scale / 2 } : b];
    });
    const option: EatOutOption = {
      plan: { ...plan, batches, meals: meals.filter((m) => !(leaves && m.batchId === batchId)) },
      move,
      problems,
      ...(leaves && move === 'freeze' && { freeze: [{ stockId: 'a lot', grams: 200 }] }),
      ...(cooked &&
        move === 'freeze' && {
          portions: [{ batchId: batchId!, grams: 400, useBy: '2027-01-08', freeze: true }],
        }),
    };
    return Promise.resolve({ options: [option] });
  };
}

describe('home again', () => {
  it('is first offered the dish the other one has at that meal, from the same pot', async () => {
    const { port, user } = open('week', await listed());
    await tapCell(user, 'Dinner, Robin, eat out');
    const kims = mealOf(thisWeek(port), 'person-b', 'dinner').batchId;
    await user.click(today().getByRole('button', { name: /^Dinner.*(out)/i }));
    await user.click(dialog().getByRole('button', { name: 'Eat at home after all' }));
    const first = screen.getAllByRole('list')[0]!.querySelector('button')!;
    expect(first.textContent!.replace(/[\u2066-\u2069]/g, '')).toContain('Kim’s dish');
    // The other dishes are still offered.
    expect(within(screen.getAllByRole('list').at(-1)!).getAllByRole('button').length).toBeGreaterThan(1);
    await user.click(first);
    const plan = thisWeek(port);
    expect(mealOf(plan, 'person-a', 'dinner')).toMatchObject({ kind: 'batch', batchId: kims });
    const shares = plan.meals.filter((m) => m.batchId === kims).reduce((sum, m) => sum + m.share!, 0);
    expect(shares).toBeCloseTo(1, 2);
  });
});

describe('home again, with a new allergy', () => {
  it('is not offered the dish the other one has if it must not be eaten', async () => {
    const { port, user } = open('week', await listed());
    await tapCell(user, 'Dinner, Robin, eat out');
    const { batchId } = mealOf(thisWeek(port), 'person-b', 'dinner');
    const pot = thisWeek(port).batches.find((b) => b.id === batchId)!;
    const { recipes, ingredients } = port.getSnapshot();
    const [label] = recipeLabels(recipes.get(pot.recipeId)!, ingredients);
    await act(() =>
      port.dispatch({ opId: 'allergy', kind: 'setLabel', personId: 'person-a', label: label!, on: true }),
    );
    await user.click(today().getByRole('button', { name: /^Dinner.*(out)/i }));
    await user.click(dialog().getByRole('button', { name: 'Eat at home after all' }));
    const page = document.body.textContent!.replace(/[\u2066-\u2069]/g, '');
    expect(screen.getAllByRole('list')[0]!.querySelector('button')).toBeTruthy();
    expect(page).not.toContain('Kim’s dish');
  });
});

describe('the bar', () => {
  it.each([
    ['later', false, /moves to .*Friday.*\./],
    ['freeze', false, /freeze its food today\./],
    ['drop', false, /is dropped\./],
    ['smaller', false, /is cooked smaller\./],
    ['later', true, /left over is eaten on .*Friday/],
    ['freeze', true, /freeze what is left over today\./],
    ['drop', true, /2.* portions are left over\./],
  ] as const)('says "%s" in one sentence (cooked: %s)', async (move, cooked, sentence) => {
    const port = await listed();
    const { batchId } = mealOf(thisWeek(port), 'person-a', 'dinner');
    if (cooked)
      await port.dispatch({
        opId: 'cooked',
        kind: 'cookBatch',
        batches: [{ batchId: batchId!, uses: [] }],
        logs: [{ batchId: batchId!, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null }],
      });
    planner.mockImplementation(fixed(move));
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    expect(bar()).toMatch(sentence);
    expect(bar().match(/\./g)).toHaveLength(1);
  });

  it('asks on the food for what the answer says to freeze, in the same step as the week', async () => {
    const port = await listed();
    const enter = {
      ...{ do: 'enter' as const, ingredientId: 'beef-mince', grams: 500, packGrams: 500 },
      ...{ rough: false, opened: false, place: 'fridge' as const, origin: 'bought' as const },
    };
    const puts = toWrites([enter], [], [], ingredients, 'home', FAKE_TODAY);
    if ('refused' in puts) throw new Error(puts.refused);
    await port.dispatch({ opId: 'home', kind: 'rows', puts });
    const id = port.getSnapshot().stock[0]!.id;
    const answer = fixed('freeze');
    planner.mockImplementation(async (args) => {
      const { options } = await answer(args);
      return { options: [{ ...options[0]!, freeze: [{ stockId: id, grams: 200 }] }] };
    });
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    const asked = () => [...askedToFreeze(port.getSnapshot().moves)];
    expect(asked()).toEqual([[id, 200]]);
    await user.click(inBar('Undo'));
    expect(asked()).toEqual([]);
  });

  it('saves an answer with problems all the same, and says what is open and off', async () => {
    planner.mockImplementation(
      fixed('drop', [
        { code: 'missingMeal', severity: 'error', date: '2027-01-08', slot: 'dinner' },
        { code: 'dayUnder', severity: 'warning', date: '2027-01-08', personId: 'person-a', actual: 900 },
        { code: 'cookDaysOver', severity: 'warning', actual: 6, limit: 5 },
      ]),
    );
    const { port, user } = open('week', await listed());
    await tapCell(user, 'Dinner, Both, eat out');
    expect(saves(port)).toHaveLength(1);
    expect(bar()).toMatch(/Choose a dish or eat out/);
    await user.click(inBar('Change'));
    expect(dialog().getByText(/Robin.*900/)).toBeTruthy();
    // What is about the choice of dishes is not about a day that misses its target.
    expect(dialog().queryByText(/you asked for/)).toBeNull();
  });

  it('shows a meal that was left without a dish: choose one, or eat out', async () => {
    planner.mockImplementationOnce(([plan, , date]) => {
      const meals = plan.meals.filter((m) => !(m.date === date && m.slot === 'lunch'));
      return Promise.resolve({
        options: [{ plan: { ...plan, meals }, move: 'drop' as const, problems: [] }],
      });
    });
    const { port, user } = open('week', await listed());
    await tapCell(user, 'Dinner, Both, eat out');
    await user.click(today().getByRole('button', { name: /Choose a dish or eat out/ }));
    expect(dialog().getByRole('link', { name: /Choose/ })).toBeTruthy();
    await user.click(dialog().getByRole('button', { name: plain('Eat out: Kim') }));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(mealOf(thisWeek(port), 'person-b', 'lunch').kind).toBe('eatenOut');
  });

  it('says that a save failed, and nothing has changed', async () => {
    const port = await listed();
    const { user } = open('week', port);
    const before = asStored(port);
    vi.spyOn(port, 'dispatch').mockRejectedValue(new Error('full'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await tapCell(user, 'Dinner, Both, eat out');
    expect(bar()).toBe('That could not be saved. Nothing has changed.');
    expect(asStored(port)).toEqual(before);
    vi.mocked(console.error).mockRestore();
  });

  it('gives plan and list back with "Undo"', async () => {
    const port = await listed();
    const before = asStored(port);
    const { user } = open('week', port);
    await tapCell(user, 'Whole day, Both, eat out');
    expect(asStored(port).list).not.toEqual(before.list);
    await user.click(inBar('Undo'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(asStored(port)).toEqual(before);
  });
});

describe('what eatOut is given', () => {
  const given = () => planner.mock.lastCall![0][6];

  it('counts ticked rows as bought, and knows that shopping has begun', async () => {
    const port = await listed();
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    expect(given().bought).toBe(false);
    await user.click(inBar('Undo'));
    const row = port.getSnapshot().list.find((r) => r.weekPlanId === thisWeek(port).id && r.ingredientId)!;
    await act(() => port.dispatch({ opId: 'tick', kind: 'checkItem', itemId: row.id, packs: row.packs }));
    await tapCell(user, 'Dinner, Both, eat out');
    expect(given().bought).toBe(true);
    expect(given().stock.some((item) => item.id.startsWith(`${row.id}:`))).toBe(true);
  });

  it('has only what is left of the freezer limit, and offers no freezing with none left', async () => {
    const port = await listed();
    await tickAll(port);
    const s = () => port.getSnapshot();
    const limit = () => context(s(), FAKE_TODAY, thisWeek(port)).freezerGrams;
    await port.dispatch({ opId: 'most', kind: 'saveSettings', patch: { freezerGrams: 9000 } });
    const before = limit();
    const patch = { text: 'Soup', place: 'freezer', grams: 400 };
    await port.dispatch({
      opId: 'note',
      kind: 'rows',
      puts: [{ table: 'household_items', id: 'soup', patch }],
    });
    expect(limit()).toBe(before - 400);
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    await user.click(inBar('Undo'));
    const moves = () => planner.mock.results.length;
    expect(moves()).toBeGreaterThan(0);
    await act(() =>
      port.dispatch({ opId: 'none', kind: 'saveSettings', patch: { freezerGrams: 0, freezerWeek: null } }),
    );
    for (const cell of ['Dinner, Both, eat out', 'Whole day, Both, eat out']) {
      await tapCell(user, cell);
      expect(given().freezerGrams).toBe(0);
      const { options } = await planner.mock.results.at(-1)!.value;
      expect(
        (options as EatOutOption[]).filter(
          (o) => o.move === 'freeze' || o.freeze || o.portions?.some((p) => p.freeze),
        ),
      ).toEqual([]);
      await user.click(inBar('Undo'));
    }
  });

  it('asks again if the other phone changed the week meanwhile, and keeps their change', async () => {
    const port = await listed();
    planner.mockImplementationOnce(async (args) => {
      const answer = await real(args);
      const plan = thisWeek(port);
      const meals = plan.meals.map((m) =>
        m.date === '2027-01-08' && m.slot === 'lunch'
          ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'skipped' as const }
          : m,
      );
      await port.remote({ opId: 'far', kind: 'savePlan', plan: { ...plan, meals }, chains: [] });
      return answer;
    });
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    expect(planner).toHaveBeenCalledTimes(2);
    expect(mealOf(thisWeek(port), 'person-a', 'lunch', '2027-01-08').kind).toBe('skipped');
    expect(mealOf(thisWeek(port), 'person-a', 'dinner').kind).toBe('eatenOut');
  });

  it('serves nobody a new dish that they may not eat', async () => {
    const port = await listed();
    await port.dispatch({ opId: 'no', kind: 'setLabel', personId: 'person-b', label: 'fish', on: true });
    const { user } = open('week', port);
    const before = thisWeek(port);
    const recipeAt = (plan: WeekPlan, key: string) => {
      const meal = plan.meals.find((m) => `${m.date}|${m.slot}|${m.personId}` === key);
      return plan.batches.find((b) => b.id === meal?.batchId)?.recipeId;
    };
    await tapCell(user, 'Whole day, Kim, eat out');
    const s = port.getSnapshot();
    const kim = s.planningPeople.find((p) => p.id === 'person-b')!;
    for (const meal of thisWeek(port).meals) {
      const key = `${meal.date}|${meal.slot}|${meal.personId}`;
      const recipeId = recipeAt(thisWeek(port), key);
      if (meal.personId !== 'person-b' || !recipeId || recipeId === recipeAt(before, key)) continue;
      expect(allowedFor(s.recipes.get(recipeId)!, kim, s.ingredients)).toBe(true);
    }
  });
});

describe('"Change"', () => {
  it('lists the answers in their order, saves another in place of the first, and "Undo" gives all back', async () => {
    const port = await listed();
    await tickAll(port);
    const before = asStored(port);
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    const { options } = (await planner.mock.results[0]!.value) as { options: EatOutOption[] };
    expect(options.length).toBeGreaterThan(1);
    await user.click(inBar('Change'));
    const rows = dialog().getAllByRole('listitem');
    expect(rows).toHaveLength(options.length);
    expect(within(rows[0]!).getByText('Chosen')).toBeTruthy();
    // Each way is a choice, and which one is chosen is also said to a screen reader.
    expect(rows.map((row) => within(row).getByRole('button').getAttribute('aria-pressed'))).toEqual(
      rows.map((_, at) => String(at === 0)),
    );
    await user.click(within(rows.at(-1)!).getByRole('button'));
    await act(() => new Promise((done) => setTimeout(done)));
    const stored = (plan: WeekPlan) => plan.batches.map((b) => `${b.id} ${b.recipeId} ${b.cookDate}`).sort();
    expect(stored(thisWeek(port))).toEqual(stored(options.at(-1)!.plan));
    await user.click(inBar('Undo'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(asStored(port)).toEqual(before);
  });

  it('can still be changed, and undone, after more ticks than can be taken back', async () => {
    const port = await listed();
    const before = asStored(port);
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    const { options } = (await planner.mock.results[0]!.value) as { options: EatOutOption[] };
    const row = port.getSnapshot().list.find((r) => r.weekPlanId === thisWeek(port).id)!;
    for (let n = 0; n <= 20; n++)
      await act(() =>
        port.dispatch({
          opId: `tick-${n}`,
          kind: 'checkItem',
          itemId: row.id,
          packs: n % 2 ? null : row.packs,
        }),
      );
    await user.click(inBar('Change'));
    await act(() => new Promise((done) => setTimeout(done)));
    await user.click(within(dialog().getAllByRole('listitem').at(-1)!).getByRole('button'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(bar()).not.toContain('changed since');
    const stored = (plan: WeekPlan) => plan.batches.map((b) => `${b.id} ${b.recipeId} ${b.cookDate}`).sort();
    expect(stored(thisWeek(port))).toEqual(stored(options.at(-1)!.plan));
    await user.click(inBar('Undo'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(asStored(port).meals).toEqual(before.meals);
    expect(asStored(port).batches).toEqual(before.batches);
  });

  it('takes a new estimate, still in one step', async () => {
    const port = await listed();
    const before = asStored(port);
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    await user.click(inBar('Change'));
    const usualOf = (id: Id) => {
      const person = port.getSnapshot().people.find((p) => p.id === id)!;
      return (person.dailyKcal - person.bufferKcal) * person.slotShares.dinner;
    };
    const said = (name: RegExp) =>
      dialog()
        .getByRole('button', { name })
        .textContent!.replace(/[\u2066-\u2069]/g, '');
    // Each size says what each one then eats.
    for (const [name, factor] of [
      [/Light/, 0.75],
      [/Normal/, 1],
      [/Large/, 1.4],
    ] as const)
      for (const [who, id] of [
        ['Robin', 'person-a'],
        ['Kim', 'person-b'],
      ] as const)
        expect(said(name)).toContain(`${who} ${formatKcal(Math.round(usualOf(id) * factor))}`);
    expect(said(/Normal/)).toContain('✓');
    expect(said(/Light/)).not.toContain('✓');
    expect(
      dialog()
        .getByRole('button', { name: /Normal/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    await user.click(dialog().getByRole('button', { name: /Light/ }));
    await act(() => new Promise((done) => setTimeout(done)));
    const usual = usualOf('person-a');
    expect(mealOf(thisWeek(port), 'person-a', 'dinner').kcalAssumed).toBe(Math.round(usual * 0.75));
    await user.click(inBar('Change'));
    await user.type(dialog().getByRole('textbox', { name: /kcal/ }), '1200');
    await user.click(dialog().getByRole('button', { name: 'Use this number' }));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(mealOf(thisWeek(port), 'person-b', 'dinner').kcalAssumed).toBe(1200);
    // A number of one's own is none of the three, and is said.
    await user.click(inBar('Change'));
    const chosen = dialog()
      .getByText(/^Chosen:/)
      .textContent!.replace(/[\u2066-\u2069]/g, '');
    expect(chosen).toContain(`Robin ${formatKcal(1200)}`);
    expect(chosen).toContain(`Kim ${formatKcal(1200)}`);
    await user.click(dialog().getByRole('button', { name: 'Close' }));
    await user.click(inBar('Undo'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(asStored(port)).toEqual(before);
  });

  it('changes nothing once the week was changed otherwise', async () => {
    const { port, user } = open('week', await listed());
    await tapCell(user, 'Dinner, Both, eat out');
    await user.click(inBar('Change'));
    const plan = thisWeek(port);
    const meals = plan.meals.filter((m) => m.date !== '2027-01-09');
    await act(() => port.remote({ opId: 'far', kind: 'savePlan', plan: { ...plan, meals }, chains: [] }));
    expect(dialog().getByText('The week has changed since. Nothing was changed.')).toBeTruthy();
    expect(dialog().queryByRole('listitem')).toBeNull();
    expect(saves(port)).toHaveLength(1);
  });

  it('keeps the first answer if saving another fails', async () => {
    const port = await listed();
    const before = asStored(port);
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    const first = asStored(port);
    await user.click(inBar('Change'));
    const dispatch = port.dispatch.bind(port);
    let failed = false;
    vi.spyOn(port, 'dispatch').mockImplementation((change) => {
      if (change.kind !== 'savePlan' || failed) return dispatch(change);
      failed = true;
      return Promise.reject(new Error('full'));
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await user.click(within(dialog().getAllByRole('listitem').at(-1)!).getByRole('button'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(bar()).toContain('That could not be saved. Nothing has changed.');
    expect(asStored(port)).toEqual(first);
    // The first answer is still one to take back.
    await user.click(inBar('Undo'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(asStored(port)).toEqual(before);
    vi.mocked(console.error).mockRestore();
  });

  it('says that the meal out is gone if not even the first answer can be saved again', async () => {
    const port = await listed();
    const before = asStored(port);
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    await user.click(inBar('Change'));
    const dispatch = port.dispatch.bind(port);
    const spy = vi.spyOn(port, 'dispatch').mockImplementation((change) => {
      return change.kind === 'savePlan' ? Promise.reject(new Error('full')) : dispatch(change);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await user.click(within(dialog().getAllByRole('listitem').at(-1)!).getByRole('button'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(asStored(port).meals).toEqual(before.meals);
    expect(bar()).toContain('the week is as it was before. Please enter it again.');
    expect(bar()).not.toContain('Nothing has changed');
    spy.mockRestore();
    await user.click(inBar('Try again'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(mealOf(thisWeek(port), 'person-a', 'dinner').kind).toBe('eatenOut');
    vi.mocked(console.error).mockRestore();
  });

  it('keeps what the other phone changed while another estimate was worked out', async () => {
    const port = await listed();
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    await user.click(inBar('Change'));
    const guest = { date: '2027-01-09', slot: 'dinner' as const, batchId: '', servings: 2 };
    planner.mockImplementationOnce(async (args) => {
      const plan = thisWeek(port);
      await port.remote({
        opId: 'far',
        kind: 'savePlan',
        plan: { ...plan, guests: [guest] },
        chains: [],
      });
      return real(args);
    });
    await user.click(dialog().getByRole('button', { name: /Light/ }));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(bar()).toContain('The week has changed since. Nothing was changed.');
    expect(thisWeek(port).guests).toHaveLength(1);
    expect(mealOf(thisWeek(port), 'person-a', 'dinner').kcalAssumed).toBeUndefined();
  });
});

describe('a worker that is slow', () => {
  afterEach(() => void vi.useRealTimers());

  it('is said to be still calculating after two seconds, for as long as it takes', async () => {
    const port = await listed();
    const { user } = open('week', port);
    let answer = () => {};
    planner.mockImplementation((args) => new Promise((done) => (answer = () => void real(args).then(done))));
    await user.click(today().getByRole('button', { name: 'Eat out' }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(dialog().getByRole('button', { name: plain('Dinner, Both, eat out') }));
    await act(() => vi.advanceTimersByTimeAsync(1900));
    expect(bar()).not.toContain('Still calculating');
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(bar()).toContain('Still calculating …');
    // Longer than a bar stays by itself.
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(bar()).toContain('Still calculating …');
    await act(async () => {
      answer();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(bar()).not.toContain('Still calculating');
    expect(inBar('Undo')).toBeTruthy();
  });
});

describe('what an answer does besides', () => {
  /** The text of the chosen answer under "Change". */
  const chosen = () =>
    dialog()
      .getAllByRole('listitem')[0]!
      .textContent!.replace(/[\u2066-\u2069]/g, '');

  /** All dishes go but one, so something stays on the list. */
  const allButOne = async (args: EatOutArgs) => {
    const { options } = await fixed('drop')(args);
    const { plan } = options[0]!;
    const batches = plan.batches.slice(-1);
    const meals = plan.meals.filter((m) => m.kind !== 'batch' || m.batchId === batches[0]!.id);
    return { options: [{ ...options[0]!, plan: { ...plan, batches, meals } }] };
  };

  it('names what is no longer to buy, and nothing as to buy, when dishes are dropped', async () => {
    planner.mockImplementation(allButOne);
    const { user } = open('week', await listed());
    await tapCell(user, 'Dinner, Both, eat out');
    await user.click(inBar('Change'));
    expect(chosen()).toContain('No longer to buy: ');
    expect(chosen()).not.toContain('To buy as well');
  });

  it('calls nothing "no longer to buy" once all is ticked, and asks again', async () => {
    planner.mockImplementation(allButOne);
    const port = await listed();
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    await act(() => tickAll(port));
    await user.click(inBar('Change'));
    await act(() => new Promise((done) => setTimeout(done)));
    expect(planner).toHaveBeenCalledTimes(2);
    expect(planner.mock.calls[1]![0][6].bought).toBe(true);
    expect(chosen()).not.toContain('No longer to buy');
  });

  it('names a dish that gives way, and guests who are not cooked for any more', async () => {
    const port = await listed();
    const guest = { date: FAKE_TODAY, slot: 'dinner' as const, batchId: '', servings: 2 };
    const { batchId } = mealOf(thisWeek(port), 'person-a', 'dinner');
    const plan = thisWeek(port);
    await port.dispatch({
      opId: 'guests',
      kind: 'savePlan',
      plan: { ...plan, guests: [{ ...guest, batchId: batchId! }] },
      chains: [],
    });
    const later = plan.batches.find((b) => b.id !== batchId && plan.meals.some((m) => m.batchId === b.id))!;
    const other = [...port.getSnapshot().recipes.values()].find((r) => r.id !== later.recipeId)!;
    planner.mockImplementation(async (args) => {
      const { options } = await fixed('drop')(args);
      const [{ plan: next }] = options as [EatOutOption];
      // Every other dish that is left gives way.
      const ids = [...port.getSnapshot().recipes.keys()];
      const batches = next.batches.map((b) => ({
        ...b,
        recipeId: b.id === later.id ? other.id : ids.find((id) => id !== b.recipeId)!,
      }));
      return { options: [{ ...options[0]!, plan: { ...next, batches, guests: [] } }] };
    });
    const { user } = open('week', port);
    await tapCell(user, 'Dinner, Both, eat out');
    expect(bar()).toContain('No guests now.');
    await user.click(inBar('Change'));
    const old = port.getSnapshot().recipes.get(later.recipeId)!;
    // All of them are named: the other lists stop at three lines and "more".
    expect(chosen().match(/ instead of /g)!.length).toBeGreaterThan(4);
    expect(chosen()).toContain(`${other.title.en} instead of ${old.title.en}.`);
    expect(chosen()).toContain('No guests to cook for on Wednesday any more.');
  });
});
