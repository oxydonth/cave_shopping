// The week page, its sheets and the swap screen on the fake port.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { hideBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort, type Scenario } from '../fake/index.tsx';
import { planAt } from '../model/plans.ts';
import { PortProvider } from '../port.ts';
import { routes } from './routes.tsx';

afterEach(() => {
  cleanup();
  hideBar();
});

const NEXT = '2027-01-10';
const DINNER_KEY = `person-a|${FAKE_TODAY}|dinner`;

function open(scenario: Scenario = 'week', path = '/week', port: FakePort = createFakePort(scenario)) {
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </PortProvider>,
  );
  return { port, user: userEvent.setup() };
}

const thisWeek = (port: FakePort) => planAt(port.getSnapshot(), FAKE_TODAY)!;
const dishOf = (port: FakePort, date: string, slot: string, person = 'person-a') => {
  const plan = thisWeek(port);
  const meal = plan.meals.find((m) => m.date === date && m.slot === slot && m.personId === person);
  return plan.batches.find((b) => b.id === meal?.batchId)?.recipeId;
};
const section = (date: string) => document.querySelector<HTMLElement>(`section[data-date="${date}"]`)!;
const today = () => within(section(FAKE_TODAY));
const dinner = () => today().getByRole('button', { name: /^Dinner/ });
const heading = (name: RegExp) => screen.getByRole('button', { name });

describe('the week', () => {
  it('opens today with both people and folds the other days', async () => {
    const { user } = open();
    expect(today().getAllByRole('listitem').length).toBeGreaterThan(2);
    expect(dinner().textContent).toMatch(/Robin.*kcal.*Kim.*kcal/);
    expect(section(FAKE_TODAY).textContent).toMatch(/(on|under|over) target/);
    expect(within(section('2027-01-07')).queryAllByRole('listitem')).toHaveLength(0);
    await user.click(heading(/Thursday/));
    expect(within(section('2027-01-07')).getAllByRole('listitem').length).toBeGreaterThan(2);
    expect(within(section(FAKE_TODAY)).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('keeps past days folded away and locked', async () => {
    const { user } = open();
    expect(section('2027-01-05')).toBeNull();
    await user.click(heading(/Earlier days/));
    await user.click(within(section('2027-01-05')).getByRole('button', { name: /Tuesday/ }));
    await user.click(within(section('2027-01-05')).getByRole('button', { name: /^Dinner/ }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByRole('link', { name: 'Recipe' })).toBeTruthy();
    expect(sheet.queryByRole('link', { name: 'Swap' })).toBeNull();
    expect(sheet.queryByRole('button', { name: /Eat out/ })).toBeNull();
  });

  it('stores guests with the tapped dish and takes them back', async () => {
    const { port, user } = open();
    await user.click(dinner());
    const sheet = within(screen.getByRole('dialog'));
    await user.click(sheet.getByRole('button', { name: /More: .*Guests/ }));
    await user.click(sheet.getByRole('button', { name: /More: .*Guests/ }));
    const batchId = thisWeek(port).meals.find((m) => m.date === FAKE_TODAY && m.slot === 'dinner')!.batchId;
    expect(thisWeek(port).guests).toEqual([{ date: FAKE_TODAY, slot: 'dinner', batchId, servings: 2 }]);
    await user.click(sheet.getByRole('button', { name: 'Undo' }));
    expect(thisWeek(port).guests.map((g) => g.servings)).toEqual([1]);
  });

  it('keeps a dish for every day, warns and stops', async () => {
    const { port, user } = open();
    await user.click(today().getByRole('button', { name: /^Breakfast/ }));
    const sheet = within(screen.getByRole('dialog'));
    await user.click(sheet.getByRole('button', { name: /Every day for .*Robin/ }));
    const usual = () => port.getSnapshot().people[0]!.usual;
    expect(usual().breakfast?.recipeId).toBe(dishOf(port, FAKE_TODAY, 'breakfast'));
    expect(usual().breakfast!.servings).toBeGreaterThan(0);
    // The other days have other breakfasts.
    expect(screen.getByText(/not in this week yet/)).toBeTruthy();
    await user.click(sheet.getByRole('button', { name: /Stop every day for .*Robin/ }));
    expect(usual()).toEqual({});
  });
});

describe('swapping', () => {
  it('takes another dinner with one tap and can be undone', async () => {
    const { port, user } = open();
    const before = dishOf(port, FAKE_TODAY, 'dinner');
    await user.click(dinner());
    await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Swap' }));
    expect(screen.getByText(/Changes: .*Wednesday.* dinner/)).toBeTruthy();
    const best = within(screen.getByRole('list', { name: 'Best three' })).getAllByRole('button');
    // Breakfasts are not offered for a dinner.
    expect(screen.queryByRole('button', { name: /Apple porridge/ })).toBeNull();
    await user.click(best[0]!);
    expect(dishOf(port, FAKE_TODAY, 'dinner')).not.toBe(before);
    expect(dishOf(port, FAKE_TODAY, 'dinner', 'person-b')).toBe(dishOf(port, FAKE_TODAY, 'dinner'));
    expect(port.changes).toHaveLength(1);
    // Back on the week, with the bar.
    await screen.findByRole('heading', { level: 1, name: 'Week' });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(dishOf(port, FAKE_TODAY, 'dinner')).toBe(before);
  });

  it('leaves the other person their dish with "only for me"', async () => {
    const { port, user } = open('week', `/week/swap?meal=${DINNER_KEY}&eaters=person-a`);
    const before = dishOf(port, FAKE_TODAY, 'dinner', 'person-b');
    await user.click(within(screen.getByRole('list', { name: 'Best three' })).getAllByRole('button')[0]!);
    expect(dishOf(port, FAKE_TODAY, 'dinner', 'person-b')).toBe(before);
    expect(dishOf(port, FAKE_TODAY, 'dinner')).not.toBe(before);
  });

  it('gives a skipped meal a dish of its own', async () => {
    const port = createFakePort('week');
    const plan = thisWeek(port);
    const meals = plan.meals.map((m) =>
      m.date === FAKE_TODAY && m.slot === 'dinner' && m.personId === 'person-a'
        ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'skipped' as const }
        : m,
    );
    await port.remote({ opId: 'x', kind: 'savePlan', plan: { ...plan, meals }, chains: [] });
    const { user } = open('week', `/week/swap?meal=${DINNER_KEY}`, port);
    expect(screen.getByRole('heading', { name: 'Choose a dish' })).toBeTruthy();
    const other = dishOf(port, FAKE_TODAY, 'dinner', 'person-b');
    await user.click(within(screen.getByRole('list', { name: 'Best three' })).getAllByRole('button')[0]!);
    expect(dishOf(port, FAKE_TODAY, 'dinner')).toBeTruthy();
    expect(dishOf(port, FAKE_TODAY, 'dinner', 'person-b')).toBe(other);
  });

  it('asks which meal a chosen dish replaces', async () => {
    const { port, user } = open('week', '/week/swap?recipe=ash');
    await user.click(screen.getAllByRole('listitem')[0]!.querySelector('button')!);
    expect(port.changes[0]).toMatchObject({ kind: 'savePlan' });
    expect(
      thisWeek(port).batches.filter((b) => b.cookDate >= FAKE_TODAY && b.recipeId === 'ash').length,
    ).toBeGreaterThan(0);
  });
});

describe('building', () => {
  const nextWeek = async (port?: FakePort) => {
    const view = open('week', '/week', port);
    await view.user.click(screen.getByRole('radio', { name: 'Next week' }));
    return view;
  };

  it('builds next week from the empty page and keeps nothing until it is used', async () => {
    const { port, user } = await nextWeek();
    expect(screen.getByText(/picks dishes for both of you/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    await screen.findByRole('button', { name: 'Use this week' });
    expect(port.changes).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Use this week' }));
    expect(planAt(port.getSnapshot(), NEXT)?.weekStart).toBe(NEXT);
  });

  it('asks before the week in use is replaced, and keeps what is cooked', async () => {
    const { port, user } = open();
    const cooked = thisWeek(port).batches.filter((b) => b.cooked);
    await user.click(screen.getByRole('button', { name: 'Plan this week again' }));
    await user.click(screen.getByRole('button', { name: 'Build' }));
    await user.click(await screen.findByRole('button', { name: 'Use this week' }));
    expect(port.changes).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Replace the plan' }));
    const plan = thisWeek(port);
    for (const batch of cooked) expect(plan.batches).toContainEqual(batch);
  });

  it('limits the freezer of this one week when it is full', async () => {
    const { port, user } = await nextWeek();
    await user.click(screen.getByRole('checkbox', { name: 'Freezer is full' }));
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    await user.click(await screen.findByRole('button', { name: 'Use this week' }));
    expect(port.getSnapshot().settings.freezerWeek).toEqual({ weekStart: NEXT, grams: 0 });
    expect(port.getSnapshot().settings.freezerGrams).toBe(1500);
    // One step.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(port.getSnapshot().settings.freezerWeek).toBeNull();
  });

  it('shows a closest week with its next steps and still lets it be used', async () => {
    const port = createFakePort('week');
    port.replies.closest = true;
    const { user } = await nextWeek(port);
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    const sheet = within(await screen.findByRole('dialog'));
    await sheet.findByText('This is the closest week.');
    expect(sheet.getByText(/Thursday.*lunch.*is open/)).toBeTruthy();
    expect(sheet.getByText(/will not keep until/)).toBeTruthy();
    expect(sheet.getByText(/takes .*90.* your limit is .*30/)).toBeTruthy();
    expect(sheet.getByRole('link', { name: 'Change the limit' })).toBeTruthy();
    await act(async () => {
      await user.click(sheet.getByRole('button', { name: 'Eat out then' }));
    });
    await screen.findByText('This is the closest week.');
    await user.click(screen.getByRole('button', { name: 'Use this week' }));
    const out = planAt(port.getSnapshot(), NEXT)!.meals.filter((m) => m.kind === 'eatenOut');
    expect(out.map((m) => [m.personId, m.date, m.slot]).sort()).toEqual([
      ['person-a', '2027-01-14', 'lunch'],
      ['person-b', '2027-01-14', 'lunch'],
    ]);
  });
});

describe('"Yesterday as planned?"', () => {
  const cooked = (port: FakePort) => thisWeek(port).batches.filter((b) => b.cooked);

  it('is not asked once the past dishes are marked', () => {
    open();
    expect(screen.queryByText(/as planned\?/)).toBeNull();
  });

  it('marks all past dishes on their days with one tap, undone with one', async () => {
    const { port, user } = open('yesterday');
    expect(screen.getByRole('heading', { name: /Since .*Sunday.* as planned\?/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    expect(port.changes).toHaveLength(1);
    expect(cooked(port).every((b) => b.cookDate < FAKE_TODAY)).toBe(true);
    expect(cooked(port)).toHaveLength(9);
    expect(port.getSnapshot().cookLogs.every((l) => l.cookedOn < FAKE_TODAY)).toBe(true);
    expect(screen.queryByText(/as planned\?/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cooked(port)).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Yes' })).toBeTruthy();
  });

  it('turns the past meals of an unticked dish into skipped ones', async () => {
    const { port, user } = open('yesterday');
    await user.click(screen.getByRole('button', { name: 'Not quite' }));
    const sheet = within(screen.getByRole('dialog'));
    await user.click(sheet.getAllByRole('checkbox')[0]!);
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    expect(cooked(port)).toHaveLength(8);
    expect(thisWeek(port).meals.filter((m) => m.kind === 'skipped')).toHaveLength(2);
    expect(screen.queryByText(/as planned\?/)).toBeNull();
  });
});
