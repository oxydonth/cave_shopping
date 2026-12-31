// privacy: sample-data. Robin and Kim and all their numbers are invented.
// "2 meals need a new dish" on the week, the list and "How things stand".
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WeekPlan } from '../../domain/types.ts';
import { hideBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort, type Scenario } from '../fake/index.tsx';
import { mealKey } from '../model/logic.ts';
import { PortProvider } from '../port.ts';
import slot from '../slot.tsx';

const clock = performance.now.bind(performance);
let skew = 0;
/** Somebody who has read the page: the guard against double taps is over. */
const click = (on: Element) => {
  skew += 600;
  return userEvent.click(on);
};
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(performance, 'now').mockImplementation(() => clock() + skew);
});
afterEach(() => {
  cleanup();
  act(hideBar);
});

function open(path: string, port: FakePort = createFakePort('brokenPlan')) {
  const router = createMemoryRouter(slot.routes, { initialEntries: [path] });
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={router} />
    </PortProvider>,
  );
  return { port, router };
}
const plain = (s: string | null) => (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');
const text = () => plain(document.body.textContent);
const TITLE = '1 meal needs a new dish';
const card = () => within(screen.getByRole('heading', { name: TITLE }).closest('section')!);
const planOf = (port: FakePort): WeekPlan => port.getSnapshot().plans[0]!;
const isOpen = (key: string) => key.includes(`|${FAKE_TODAY}|dinner`);
const rest = (plan: WeekPlan) => plan.meals.filter((m) => !isOpen(mealKey(m)));
const press = (name: string) => click(screen.getByRole('button', { name }));
/** As if the other phone had planned the dinner of Friday away. */
const breakFriday = async (port: FakePort) => {
  const plan = planOf(port);
  const gone = plan.meals.find((m) => m.date === '2027-01-08' && m.slot === 'dinner')!.batchId;
  await act(() =>
    port.remote({
      opId: 'r1',
      kind: 'savePlan',
      plan: { ...plan, batches: plan.batches.filter((b) => b.id !== gone) },
      chains: [],
    }),
  );
};

describe('meals without a dish', () => {
  it.each(['/week', '/list', '/status'])('%s fixes them in one step, and nothing else', async (path) => {
    const { port } = open(path);
    const before = planOf(port);
    await click(card().getByRole('button', { name: 'Fix' }));
    expect(await screen.findByText('The week fits again.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: TITLE })).toBeNull();
    const after = planOf(port);
    const pots = new Set(after.batches.map((b) => b.id));
    expect(after.meals.every((m) => m.kind !== 'batch' || pots.has(m.batchId!))).toBe(true);
    expect(
      rest(after)
        .map((m) => JSON.stringify(m))
        .sort(),
    ).toEqual(
      rest(before)
        .map((m) => JSON.stringify(m))
        .sort(),
    );
    expect(port.changes).toHaveLength(1);
    await press('Undo');
    await waitFor(() => expect(planOf(port).batches).toHaveLength(before.batches.length));
  });

  it('are named, each with the way to choose a dish', async () => {
    const { router } = open('/week');
    expect(plain(card().getByRole('listitem').textContent)).toBe('Wednesday, dinnerChoose a dish');
    await click(card().getByRole('link'));
    expect(router.state.location.pathname + router.state.location.search).toContain(
      '/week/swap?meal=person-a',
    );
    expect(screen.getAllByRole('button').length).toBeGreaterThan(1);
  });

  it('do not keep the other dishes of that day from being swapped, nor their own', async () => {
    const port = createFakePort('brokenPlan');
    open(`/week/swap?meal=${encodeURIComponent(`person-a|${FAKE_TODAY}|lunch`)}`, port);
    expect(
      within(screen.getByRole('list', { name: 'Best three' })).getAllByRole('button').length,
    ).toBeGreaterThan(0);
    cleanup();
    open(`/week/swap?meal=${encodeURIComponent(`person-a|${FAKE_TODAY}|dinner`)}`, port);
    await click(within(screen.getByRole('list', { name: 'Best three' })).getAllByRole('button')[0]!);
    await waitFor(() => expect(port.changes).toHaveLength(1));
    // The server takes no other id.
    const { batchId } = planOf(port).meals.find((m) => isOpen(mealKey(m)))!;
    expect(batchId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });

  it('stay as they are if no dish is found, and the card says what is left to do', async () => {
    const port = createFakePort('brokenPlan');
    const build = vi.spyOn(port, 'build').mockImplementation(async (input) => ({
      impossible: [],
      proven: true,
      closest: { ...planOf(port), meals: input.keep.meals, batches: input.keep.batches },
      problems: [],
    }));
    open('/week', port);
    await click(card().getByRole('button', { name: 'Fix' }));
    expect(await screen.findByText(/^No dish was found for these meals/)).toBeTruthy();
    // Once with the amounts as they are, once with other ones.
    expect(build).toHaveBeenCalledTimes(2);
    expect(port.changes).toEqual([]);
    expect(card().getByRole('link')).toBeTruthy();
  });

  it('are looked for again if the other phone changes the week meanwhile', async () => {
    const port = createFakePort('brokenPlan');
    const { build } = port;
    let first = true;
    const spy = vi.spyOn(port, 'build').mockImplementation(async (input, signal) => {
      const result = await build(input, signal);
      if (first) {
        first = false;
        await breakFriday(port);
      }
      return result;
    });
    open('/week', port);
    await click(card().getByRole('button', { name: 'Fix' }));
    expect(await screen.findByText('The week fits again.')).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
    const pots = new Set(planOf(port).batches.map((b) => b.id));
    expect(planOf(port).meals.every((m) => m.kind !== 'batch' || pots.has(m.batchId!))).toBe(true);
  });

  it('say so if planning fails, and can be tried again', async () => {
    const port = createFakePort('brokenPlan');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(port, 'build').mockRejectedValueOnce(new Error('no worker'));
    open('/week', port);
    await click(card().getByRole('button', { name: 'Fix' }));
    expect(await screen.findByText('The week could not be built. Please try again.')).toBeTruthy();
    await click(card().getByRole('button', { name: 'Fix' }));
    expect(await screen.findByText('The week fits again.')).toBeTruthy();
  });

  it('first need the daily target of both', async () => {
    const port = createFakePort('brokenPlan');
    await port.dispatch({ opId: 't', kind: 'savePerson', id: 'person-b', patch: { dailyKcal: 0 } });
    open('/week', port);
    expect(card().queryByRole('button')).toBeNull();
    expect(card().getAllByRole('link')[0]!.getAttribute('href')).toBe('/settings/person/person-b/target');
  });

  it.each(['week', 'noPlan', 'yesterday', 'unknownDish'] as Scenario[])('are none in "%s"', (scenario) => {
    open('/week', createFakePort(scenario));
    expect(text()).not.toMatch(/needs? a new dish/);
  });

  it('that the other phone opens move no row of the list before "Show"', async () => {
    const { port } = open('/list', createFakePort('week'));
    const rows = () => screen.getAllByRole('checkbox').map((r) => plain(r.closest('li')!.textContent));
    const before = rows();
    await breakFriday(port);
    expect(text()).not.toContain('needs a new dish');
    expect(rows()).toEqual(before);
    await click(await screen.findByRole('button', { name: /Show/ }));
    expect(text()).toContain(TITLE);
  });

  it('wait behind "Show" on the list also if none of its rows changes', async () => {
    const { port } = open('/list', createFakePort('week'));
    const plan = planOf(port);
    const isFriday = (m: { date: string; slot: string }) => m.date === '2027-01-08' && m.slot === 'dinner';
    // One pot as large as before, for one person: the same shopping.
    const meals = plan.meals.flatMap((m) =>
      !isFriday(m) ? [m] : m.personId === 'person-a' ? [{ ...m, share: 1 }] : [],
    );
    await act(() => port.remote({ opId: 'r2', kind: 'savePlan', plan: { ...plan, meals }, chains: [] }));
    expect(text()).not.toContain('needs a new dish');
    await click(await screen.findByRole('button', { name: /1 change.*Show/ }));
    expect(text()).toContain(TITLE);
    expect(plain(card().getByRole('listitem').textContent)).toContain('Kim');
  });
});
