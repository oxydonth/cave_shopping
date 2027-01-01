// The week page, its sheets and the swap screen on the fake port.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hideBar } from '../base/index.ts';
import { installTapGuard, TAP_MS } from '../base/tapGuard.ts';
import { createFakePort, FAKE_TODAY, type FakePort, type Scenario } from '../fake/index.tsx';
import { mealKey } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { rowId } from '../../sync/ids.ts';
import { newId, PortProvider } from '../port.ts';
import { routes } from './routes.tsx';

afterEach(() => {
  cleanup();
  hideBar();
});

const NEXT = '2027-01-10';
const DINNER_KEY = `person-a|${FAKE_TODAY}|dinner`;

function open(
  scenario: Scenario = 'week',
  path = '/week',
  port: FakePort = createFakePort(scenario),
  today = FAKE_TODAY,
) {
  render(
    <PortProvider port={port} today={today}>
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
  it('opens today with both people; a day opens and closes on its own', async () => {
    const { user } = open();
    expect(today().getAllByRole('listitem').length).toBeGreaterThan(2);
    expect(dinner().textContent).toMatch(/Robin.*kcal.*Kim.*kcal/);
    expect(section(FAKE_TODAY).textContent).toMatch(/(on|under|over) target/);
    expect(within(section('2027-01-07')).queryAllByRole('listitem')).toHaveLength(0);
    await user.click(heading(/Thursday/));
    expect(within(section('2027-01-07')).getAllByRole('listitem').length).toBeGreaterThan(2);
    // Today stays open, so that the tapped header does not move.
    expect(within(section(FAKE_TODAY)).getAllByRole('listitem').length).toBeGreaterThan(2);
    await user.click(heading(/^.?Today/));
    expect(within(section(FAKE_TODAY)).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('says what the week misses, but not what is past or cannot be helped', () => {
    const { port } = open();
    const error = { severity: 'error' as const, personId: 'person-a' };
    const problems = [
      { ...error, code: 'weekUnder' as const },
      { ...error, code: 'proteinLow' as const, date: '2027-01-07', actual: 61, limit: 90 },
      { ...error, code: 'dayOver' as const, date: '2027-01-05', actual: 2400 },
      { ...error, code: 'dayUnder' as const, date: '2027-01-08', actual: 1500, severity: 'warning' as const },
    ];
    act(() => port.set({ problems: { [thisWeek(port).id]: problems } }));
    const card = screen.getByRole('heading', { name: 'Something in the week does not fit' }).parentElement!;
    expect([...card.querySelectorAll('p')].map((p) => p.textContent.replace(/[\u2068\u2069]/g, ''))).toEqual([
      'Robin: the week is below the target.',
      'Robin, Thursday: 61 g protein, 90 g wanted.',
    ]);
    act(() => port.set({ problems: {} }));
    expect(screen.queryByRole('heading', { name: 'Something in the week does not fit' })).toBeNull();
  });

  it('says nothing of a target that no amounts were found to meet', async () => {
    const port = createFakePort('week');
    await port.dispatch({ opId: 'more', kind: 'savePerson', id: 'person-a', patch: { dailyKcal: 12_000 } });
    open('week', '/week', port);
    const miss = { severity: 'error' as const, personId: 'person-a' };
    const problems = [
      { ...miss, code: 'weekUnder' as const },
      { ...miss, code: 'dayUnder' as const, date: FAKE_TODAY, actual: 2400 },
    ];
    act(() => port.set({ problems: { [thisWeek(port).id]: problems } }));
    expect(screen.queryByRole('heading', { name: 'Something in the week does not fit' })).toBeNull();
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
    // No bar for a stepper: "minus" takes it back.
    expect(sheet.queryByRole('button', { name: 'Undo' })).toBeNull();
    await user.click(sheet.getByRole('button', { name: /Less: .*Guests/ }));
    expect(thisWeek(port).guests.map((g) => g.servings)).toEqual([1]);
  });

  it('says at the meal that a cooked pot is too small for the guests, who can then be fewer', async () => {
    const port = createFakePort('week');
    const { date, slot, batchId } = thisWeek(port).meals.find((m) => mealKey(m) === DINNER_KEY)!;
    const at = { planId: thisWeek(port).id, date, slot, batchId: batchId! };
    // A pot of two servings, of which the two eat one: one is left for guests.
    const halves = ['person-a', 'person-b'].map((personId) => {
      const meal = { planId: at.planId, personId, date, slot };
      return { table: 'meals' as const, id: rowId('meals', meal), patch: { ...meal, share: 0.25 } };
    });
    const pot = { table: 'batches' as const, id: batchId!, patch: { scale: 1 } };
    await port.remote({ opId: newId(), kind: 'rows', puts: [pot, ...halves] });
    // Today's dinner is cooked, and then the other phone, which has not seen that, invites six.
    await port.remote({
      opId: newId(),
      kind: 'cookBatch',
      batches: [{ batchId: batchId!, uses: [] }],
      logs: [{ batchId: batchId!, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null }],
    });
    await port.remote({
      opId: newId(),
      kind: 'rows',
      puts: [{ table: 'guest_meals', id: rowId('guest_meals', at), patch: { ...at, servings: 6 } }],
    });
    const sentence = /cooked pot does not hold enough for this meal/;
    // The day after, there is nothing left to do about it.
    const later = open('week', '/week', port, '2027-01-07').user;
    await later.click(screen.getByRole('button', { name: /Earlier days/ }));
    await later.click(section(FAKE_TODAY).querySelector('button')!);
    expect(dinner().textContent).toContain('6 guests');
    expect(dinner().textContent).not.toMatch(sentence);
    await later.click(dinner());
    expect(screen.getByRole('dialog').textContent).not.toMatch(sentence);
    cleanup();
    const { user } = open('week', '/week', port);
    expect(dinner().textContent).toMatch(sentence);
    expect(dinner().textContent).toContain('6 guests');
    // Said once: at this meal, and at no other of the day.
    expect(section(FAKE_TODAY).textContent!.split('cooked pot does not hold')).toHaveLength(2);

    await user.click(dinner());
    const sheet = within(screen.getByRole('dialog'));
    // Said again where the number is changed.
    expect(sheet.getByText(sentence).textContent).toContain('have fewer guests');
    const fewer = () => sheet.getByRole('button', { name: /Less: .*Guests/ });
    const entered = () => planAt(port.getSnapshot(), FAKE_TODAY)!.guests.find((g) => g.date === date);
    await user.click(fewer());
    await act(async () => {});
    await waitFor(() => expect(dinner().textContent).toContain('5 guests'));
    // What was entered is stored each time, also where it is just what the pot shows.
    for (let guests = 4; guests >= 1; guests--) {
      await user.click(fewer());
      await act(async () => {});
    }
    await waitFor(() => expect(dinner().textContent).toContain('1 guest'));
    expect(dinner().textContent).not.toMatch(sentence);
    expect(sheet.queryByText(sentence)).toBeNull();
    // The stepper stays, now that the pot is enough for them.
    await user.click(fewer());
    await waitFor(() => expect(entered()).toBeUndefined());
    expect(dinner().textContent).not.toMatch(/guest/);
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

/** The other phone adds two guests to tonight's dinner. */
const guestsElsewhere = (port: FakePort) => {
  const plan = thisWeek(port);
  const batchId = plan.meals.find((m) => m.date === FAKE_TODAY && m.slot === 'dinner')!.batchId!;
  const guests = [{ date: FAKE_TODAY, slot: 'dinner' as const, batchId, servings: 2 }];
  return act(async () => {
    await port.remote({ opId: 'far', kind: 'savePlan', plan: { ...plan, guests }, chains: [] });
  });
};

describe('the other phone', () => {
  it('moves nothing by itself: its changes wait behind "Show"', async () => {
    const { port, user } = open();
    const before = section(FAKE_TODAY).textContent;
    await guestsElsewhere(port);
    const button = await screen.findByRole('button', { name: /1.? change · Show/ });
    expect(section(FAKE_TODAY).textContent).toBe(before);
    await user.click(button);
    expect(dinner().textContent).toMatch(/2.? guests/);
    expect(screen.queryByRole('button', { name: /Show$/ })).toBeNull();
  });

  it('holds back what would appear above the days, too', async () => {
    const { port, user } = open('yesterday');
    const plan = thisWeek(port);
    const ids = plan.batches.filter((b) => b.cookDate < FAKE_TODAY).map((b) => b.id);
    await act(async () => {
      await port.remote({
        opId: 'far',
        kind: 'cookBatch',
        batches: ids.map((batchId) => ({ batchId, uses: [] })),
        logs: ids.map((batchId) => ({
          batchId,
          group: null,
          cookedOn: FAKE_TODAY,
          netGrams: null,
          potId: null,
        })),
      });
    });
    const button = await screen.findByRole('button', { name: /change.* · Show/ });
    expect(screen.getByRole('button', { name: 'Yes' })).toBeTruthy();
    await user.click(button);
    expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull();
  });

  it('is shown at once with what this phone changes itself', async () => {
    const { port, user } = open();
    await guestsElsewhere(port);
    await user.click(today().getByRole('button', { name: /^Breakfast/ }));
    const sheet = within(screen.getByRole('dialog'));
    await user.click(sheet.getByRole('button', { name: /More: .*Guests/ }));
    await act(async () => {});
    await user.click(sheet.getByRole('button', { name: 'Close' }));
    expect(dinner().textContent).toMatch(/2.? guests/);
    expect(today().getByRole('button', { name: /^Breakfast/ }).textContent).toMatch(/1.? guest/);
    expect(screen.queryByRole('button', { name: /Show$/ })).toBeNull();
  });

  const cookElsewhere = (port: FakePort) => {
    const batchId = thisWeek(port).meals.find((m) => m.date === FAKE_TODAY && m.slot === 'dinner')!.batchId!;
    return act(async () => {
      await port.remote({
        opId: 'far',
        kind: 'cookBatch',
        batches: [{ batchId, uses: [] }],
        logs: [{ batchId, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null }],
      });
    });
  };
  const eatOutElsewhere = (port: FakePort) => {
    const plan = thisWeek(port);
    const meals = plan.meals.map((m) =>
      m.date === '2027-01-08' && m.slot === 'dinner'
        ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' as const }
        : m,
    );
    return act(async () => {
      await port.remote({ opId: 'far', kind: 'savePlan', plan: { ...plan, meals }, chains: [] });
    });
  };

  it.each([
    ['cooks', cookElsewhere],
    ['enters eating out', eatOutElsewhere],
  ])('%s while the preview is open: nothing is replaced unseen', async (_, change) => {
    const { port, user } = open();
    await user.click(screen.getByRole('button', { name: 'Plan this week again' }));
    await user.click(screen.getByRole('button', { name: 'Build' }));
    await screen.findByRole('button', { name: 'Use this week' });
    await change(port);
    const theirs = thisWeek(port);
    await user.click(screen.getByRole('button', { name: 'Use this week' }));
    expect(await screen.findByText(/nothing was saved/)).toBeTruthy();
    expect(port.changes).toHaveLength(0);
    // The new suggestion keeps what they did.
    await user.click(screen.getByRole('button', { name: 'Use this week' }));
    await user.click(screen.getByRole('button', { name: 'Replace the plan' }));
    const plan = thisWeek(port);
    for (const batch of theirs.batches.filter((b) => b.cooked)) expect(plan.batches).toContainEqual(batch);
    const out = theirs.meals.filter((m) => m.kind === 'eatenOut');
    for (const meal of out) expect(plan.meals).toContainEqual(meal);
  });

  it('keeps what they entered while the choices were still open', async () => {
    const { port, user } = open();
    await user.click(screen.getByRole('button', { name: 'Plan this week again' }));
    await eatOutElsewhere(port);
    await user.click(screen.getByRole('button', { name: 'Build' }));
    await user.click(await screen.findByRole('button', { name: 'Use this week' }));
    await user.click(screen.getByRole('button', { name: 'Replace the plan' }));
    const out = thisWeek(port).meals.filter((m) => m.date === '2027-01-08' && m.slot === 'dinner');
    expect(out.map((m) => m.kind)).toEqual(['eatenOut', 'eatenOut']);
  });

  it('does not take its own new ids for their change, with a dish eaten every day', async () => {
    const port = createFakePort('week');
    const usual = { breakfast: { recipeId: 'porridge', servings: 1 } };
    await port.dispatch({ opId: 'own', kind: 'savePerson', id: 'person-a', patch: { usual } });
    const { user } = open('week', '/week', port);
    await user.click(screen.getByRole('radio', { name: 'Next week' }));
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    await user.click(await screen.findByRole('button', { name: 'Use this week' }));
    expect(screen.queryByText(/nothing was saved/)).toBeNull();
    expect(planAt(port.getSnapshot(), NEXT)?.weekStart).toBe(NEXT);
  });

  it('checks again when "Replace" is tapped', async () => {
    const { port, user } = open();
    await user.click(screen.getByRole('button', { name: 'Plan this week again' }));
    await user.click(screen.getByRole('button', { name: 'Build' }));
    await user.click(await screen.findByRole('button', { name: 'Use this week' }));
    await cookElsewhere(port);
    await user.click(screen.getByRole('button', { name: 'Replace the plan' }));
    expect(await screen.findByText(/nothing was saved/)).toBeTruthy();
    expect(port.changes).toHaveLength(0);
  });
});

describe('marked on the other phone first', () => {
  /** The other phone says that these were cooked, while this one still asks. */
  const cookedThere = async (port: FakePort, ids: string[]) => {
    await act(async () => {
      await port.remote({
        opId: 'far',
        kind: 'cookBatch',
        batches: ids.map((batchId) => ({ batchId, uses: [] })),
        logs: ids.map((batchId) => ({
          batchId,
          group: null,
          cookedOn: FAKE_TODAY,
          netGrams: null,
          potId: null,
        })),
      });
    });
    await screen.findByRole('button', { name: /· Show/ });
  };
  const past = (port: FakePort) =>
    thisWeek(port)
      .batches.filter((b) => b.cookDate < FAKE_TODAY)
      .sort((a, b) => a.cookDate.localeCompare(b.cookDate));

  it('stays cooked when "Not quite" says it was not, and the person is told', async () => {
    const { port, user } = open('yesterday');
    await cookedThere(port, [past(port)[0]!.id]);
    await user.click(screen.getByRole('button', { name: 'Not quite' }));
    const sheet = within(screen.getByRole('dialog'));
    await user.click(sheet.getAllByRole('checkbox')[0]!);
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    expect(thisWeek(port).meals.filter((m) => m.kind === 'skipped')).toHaveLength(0);
    expect(past(port).filter((b) => b.cooked)).toHaveLength(9);
    expect(screen.getByText(/other phone marked some of this first/)).toBeTruthy();
    expect(screen.queryByText(/as planned\?/)).toBeNull();
  });

  it('is only said when nothing is left to store', async () => {
    const { port, user } = open('yesterday');
    await cookedThere(
      port,
      past(port).map((b) => b.id),
    );
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    expect(port.changes).toHaveLength(0);
    expect(screen.getByText(/other phone marked some of this first/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('after midnight, with the page still open', () => {
  function running() {
    const port = createFakePort('week');
    const router = createMemoryRouter(routes, { initialEntries: ['/week'] });
    const page = (day: string) => (
      <PortProvider port={port} today={day}>
        <RouterProvider router={router} />
      </PortProvider>
    );
    const view = render(page(FAKE_TODAY));
    const on = (day: string) => view.rerender(page(day));
    const open = (date: string) => within(section(date)).queryAllByRole('listitem').length > 0;
    return { user: userEvent.setup(), on, open };
  }

  it('opens the new day, and leaves the days opened by hand open', async () => {
    const { user, on, open } = running();
    await user.click(heading(/Friday/));
    expect(open('2027-01-07')).toBe(false);
    on('2027-01-07');
    expect(open('2027-01-07')).toBe(true);
    expect(open('2027-01-08')).toBe(true);
  });

  it('shows "This week" once the next week has begun, not before', async () => {
    const { user, on } = running();
    const chosen = () => screen.getByRole<HTMLInputElement>('radio', { name: 'Next week' }).checked;
    await user.click(screen.getByRole('radio', { name: 'Next week' }));
    on('2027-01-07');
    expect(chosen()).toBe(true);
    on('2027-01-10');
    expect(chosen()).toBe(false);
  });
});

describe('a cooked dish in its sheet', () => {
  it('says so, also when opened again, and has the way back', async () => {
    const { port, user } = open();
    const dinnerCell = () => today().getByRole('button', { name: /^Dinner/ });
    const sheet = () => within(screen.getByRole('dialog'));
    const batchId = thisWeek(port).meals.find((m) => m.date === FAKE_TODAY && m.slot === 'dinner')!.batchId!;
    const cooked = () => thisWeek(port).batches.find((b) => b.id === batchId)!.cooked === true;
    await user.click(dinnerCell());
    await user.click(sheet().getByRole('button', { name: 'Mark as cooked' }));
    expect(cooked()).toBe(true);
    expect(sheet().getByText(/^Cooked on /)).toBeTruthy();
    await user.click(sheet().getByRole('button', { name: 'Close' }));
    await user.click(dinnerCell());
    expect(sheet().getByText(/^Cooked on /)).toBeTruthy();
    expect(sheet().queryByRole('button', { name: 'Mark as cooked' })).toBeNull();
    await user.click(sheet().getByRole('button', { name: 'Not cooked after all' }));
    expect(cooked()).toBe(false);
    expect(sheet().queryByText(/^Cooked on /)).toBeNull();
    expect(sheet().getByRole('button', { name: 'Mark as cooked' })).toBeTruthy();
  });
});

describe('two plans for one week', () => {
  const twoPlans = async () => {
    const port = createFakePort('yesterday');
    const first = thisWeek(port);
    const second = {
      ...first,
      id: 'other-plan',
      batches: first.batches.map((b) => ({ ...b, id: `other-${b.id}` })),
      meals: first.meals.map((m) => ({ ...m, ...(m.batchId && { batchId: `other-${m.batchId}` }) })),
    };
    await port.remote({ opId: 'far', kind: 'savePlan', plan: second, chains: [] });
    expect(port.getSnapshot().plans.filter((p) => p.weekStart === first.weekStart)).toHaveLength(2);
    return { inUse: thisWeek(port).id, ...open('yesterday', '/week', port) };
  };

  it('"Not quite" skips meals of the plan in use only', async () => {
    const { port, user, inUse } = await twoPlans();
    await user.click(screen.getByRole('button', { name: 'Not quite' }));
    const sheet = within(screen.getByRole('dialog'));
    await user.click(sheet.getAllByRole('checkbox')[0]!);
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    for (const plan of port.getSnapshot().plans) {
      const skipped = plan.meals.filter((m) => m.kind === 'skipped').length;
      expect(skipped).toBe(plan.id === inUse ? 2 : 0);
    }
  });

  it('"Yes" marks only the dishes of the plan in use', async () => {
    const { port, user, inUse } = await twoPlans();
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    for (const plan of port.getSnapshot().plans) {
      const cooked = plan.batches.filter((b) => b.cooked).length;
      expect(cooked).toBe(plan.id === inUse ? 9 : 0);
    }
  });
});

const failOnce = (port: FakePort) => vi.spyOn(port, 'dispatch').mockRejectedValueOnce(new Error('full'));

describe('a save that fails', () => {
  it('is said, and the preview stays', async () => {
    const { port, user } = open();
    failOnce(port);
    await user.click(screen.getByRole('radio', { name: 'Next week' }));
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    await user.click(await screen.findByRole('button', { name: 'Use this week' }));
    expect(screen.getByText(/could not be saved/)).toBeTruthy();
    expect(screen.queryByText('The new week is saved.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Use this week' }));
    expect(planAt(port.getSnapshot(), NEXT)?.weekStart).toBe(NEXT);
  });

  it('leaves the swap screen usable', async () => {
    const { port, user } = open('week', `/week/swap?meal=${DINNER_KEY}`);
    const before = dishOf(port, FAKE_TODAY, 'dinner');
    failOnce(port);
    const first = () => within(screen.getByRole('list', { name: 'Best three' })).getAllByRole('button')[0]!;
    await user.click(first());
    expect(screen.getByRole('heading', { level: 1, name: 'Swap' })).toBeTruthy();
    expect(screen.getByText(/could not be saved/)).toBeTruthy();
    await user.click(first());
    expect(dishOf(port, FAKE_TODAY, 'dinner')).not.toBe(before);
  });

  it('keeps what was ticked in "Not quite"', async () => {
    const { port, user } = open('yesterday');
    failOnce(port);
    await user.click(screen.getByRole('button', { name: 'Not quite' }));
    const sheet = within(screen.getByRole('dialog'));
    await user.click(sheet.getAllByRole('checkbox')[0]!);
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(/could not be saved/)).toBeTruthy();
    expect(sheet.getAllByRole<HTMLInputElement>('checkbox')[0]!.checked).toBe(false);
  });
});

describe('quick taps on a slow store', () => {
  it('all count for guests', async () => {
    const port = createFakePort('week');
    const store = port.dispatch.bind(port);
    vi.spyOn(port, 'dispatch').mockImplementation(async (change) => {
      await new Promise((done) => setTimeout(done, 100));
      await store(change);
    });
    const { user } = open('week', '/week', port);
    await user.click(dinner());
    const sheet = within(screen.getByRole('dialog'));
    const more = sheet.getByRole('button', { name: /More: .*Guests/ });
    await user.click(more);
    await user.click(more);
    await user.click(more);
    // The number follows the taps, not the store.
    expect(sheet.getByRole('group', { name: 'Guests' }).textContent).toContain('3');
    await waitFor(() => expect(thisWeek(port).guests.map((g) => g.servings)).toEqual([3]));
  });
});

describe('the keyboard', () => {
  it('lands on the swapped meal', async () => {
    const { user } = open('week', `/week/swap?meal=${DINNER_KEY}`);
    within(screen.getByRole('list', { name: 'Best three' }))
      .getAllByRole('button')[0]!
      .focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { level: 1, name: 'Week' });
    await waitFor(() => expect(document.activeElement).toBe(dinner()));
  });
});

describe('a build that takes a while', () => {
  const slow = (port: FakePort) => {
    const build = port.build.bind(port);
    return vi.spyOn(port, 'build').mockImplementation(async (input, signal) => {
      await new Promise((done) => setTimeout(done, 100));
      signal.throwIfAborted();
      return build(input, signal);
    });
  };
  const next = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('radio', { name: 'Next week' }));
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
  };

  it('starts again when the data changes meanwhile', async () => {
    const { port, user } = open();
    const built = slow(port);
    await next(user);
    await guestsElsewhere(port);
    await act(async () => {
      await port.remote({ opId: 'cold', kind: 'saveSettings', patch: { freezerGrams: 0 } });
    });
    await screen.findByRole('button', { name: 'Use this week' });
    // Once more for each change, and only the newest one is left running.
    const calls = built.mock.calls;
    expect(calls.map(([, signal]) => signal.aborted)).toEqual([true, true, false]);
    expect(calls.at(-1)![0].freezerGrams).toBe(0);
  });

  it('is cancelled when its sheet closes', async () => {
    const { port, user } = open();
    const built = slow(port);
    await next(user);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(built.mock.calls[0]![1].aborted).toBe(true);
  });

  it('shows a preview that takes no tap until the finger has rested', async () => {
    const stop = installTapGuard();
    const { port } = open();
    slow(port);
    const tap = (target: HTMLElement, x: number) => fireEvent.click(target, { detail: 1, clientX: x });
    tap(screen.getByRole('radio', { name: 'Next week' }), 100);
    tap(screen.getByRole('button', { name: 'Build a week' }), 500);
    const use = await screen.findByRole('button', { name: 'Use this week' });
    tap(use, 900);
    await act(async () => {});
    expect(port.changes).toHaveLength(0);
    await new Promise((done) => setTimeout(done, TAP_MS + 50));
    tap(use, 900);
    await act(async () => {});
    expect(port.changes).toHaveLength(1);
    stop();
  });
});

describe('while the shops are closed', () => {
  const on = (day: string) => open('real', '/week', createFakePort('real', { today: day }), day);
  const preview = () => screen.findByRole('button', { name: 'Another suggestion' }, { timeout: 20_000 });

  it('says why meals are eaten out, and whom nobody cooks for', { timeout: 30_000 }, async () => {
    // A Sunday with nothing at home.
    const { user } = on('2027-01-10');
    await user.click(screen.getByText(/Guests at dinner/));
    await user.click(screen.getByRole('button', { name: /More: .*Sunday/ }));
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    await preview();
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/shops are closed today: eat out/)).toBeTruthy();
    expect(sheet.getByText(/Nothing is planned for the guests on .*Sunday/)).toBeTruthy();
    expect(sheet.getByRole('button', { name: 'Use this week' })).toBeTruthy();
  });

  it('gives a past holiday as the reason for no trip', { timeout: 30_000 }, async () => {
    // Friday, a holiday: this week's trip was due on Saturday the 26th, a holiday too, and is
    // now the Saturday to come. "Shop on Saturday, closed on Saturday" would say nothing.
    const { user } = on('2027-01-01');
    await user.click(screen.getByRole('button', { name: /^(Build a week|Plan this week again)$/ }));
    await preview();
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/shops are closed today: eat out/)).toBeTruthy();
    expect(sheet.queryByText(/Shop on /)).toBeNull();
  });

  it('says why the trip moved while the usual day is still to come', { timeout: 30_000 }, async () => {
    const { user } = on('2026-12-26');
    await user.click(screen.getByRole('radio', { name: 'Next week' }));
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    await preview();
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/Shop on .*Monday.*: the shops are closed on .*Saturday/)).toBeTruthy();
  });

  it('turns to next week if nothing is left of this one', { timeout: 30_000 }, async () => {
    // Christmas: the last day of the week is closed, as are the two days after it.
    const { user } = on('2026-12-26');
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    const sheet = within(screen.getByRole('dialog'));
    expect(await sheet.findByText(/Plan next week instead/, {}, { timeout: 20_000 })).toBeTruthy();
    expect(sheet.queryByRole('button', { name: 'Use this week' })).toBeNull();
    await user.click(sheet.getByRole('button', { name: 'Plan next week' }));
    expect(screen.getByText(/No plan for next week/)).toBeTruthy();
  });

  it('names the closed day if that is not today', { timeout: 30_000 }, async () => {
    // Saturday, a holiday: next week starts with a Sunday.
    const { user } = on('2026-12-26');
    await user.click(screen.getByRole('radio', { name: 'Next week' }));
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    await preview();
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/shops are closed on .*Sunday.*: eat out/)).toBeTruthy();
    expect(sheet.queryByText(/closed today/)).toBeNull();
  });

  it('never offers a week without a single dish', { timeout: 30_000 }, async () => {
    const port = createFakePort('real');
    // Nobody can eat anything.
    const excludedRecipes = [...port.getSnapshot().recipes.keys()];
    for (const { id } of port.getSnapshot().people)
      await port.dispatch({ opId: `none-${id}`, kind: 'savePerson', id, patch: { excludedRecipes } });
    const { user } = open('real', '/week', port);
    await user.click(screen.getByRole('button', { name: 'Build a week' }));
    await preview();
    expect(screen.queryByRole('button', { name: 'Use this week' })).toBeNull();
  });
});

describe('somebody without a daily target', () => {
  async function without(scenario: Scenario) {
    const port = createFakePort(scenario);
    await port.dispatch({ opId: 'none', kind: 'savePerson', id: 'person-b', patch: { dailyKcal: 0 } });
    return open(scenario, '/week', port);
  }
  const link = () => screen.getByRole('link', { name: /Set .*Kim.* target/ });

  it('is named on the empty page, with a link and no way to build', async () => {
    await without('real');
    expect(screen.getByText(/Kim.* has no daily target yet/)).toBeTruthy();
    expect(link().getAttribute('href')).toBe('/settings/person/person-b/target');
    expect(screen.queryByRole('button', { name: /Build/ })).toBeNull();
  });

  it('is named instead of planning the week again', async () => {
    const { user } = await without('week');
    await user.click(screen.getByRole('button', { name: 'Plan this week again' }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/Kim.* has no daily target yet/)).toBeTruthy();
    expect(sheet.getByRole('link', { name: /Set .*Kim.* target/ })).toBeTruthy();
    expect(sheet.queryByRole('button', { name: /Build/ })).toBeNull();
  });
});
