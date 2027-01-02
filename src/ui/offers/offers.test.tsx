// The comparison from end to end over the fake port: "Compare shops", the answer, "Use this plan" and
// the list, with offers typed into the store.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SlotsContext } from '../../app/slot-context.ts';
import { rowId } from '../../sync/ids.ts';
import type { Write } from '../../domain/types.ts';
import { createFakePort, type FakePort } from '../fake/index.tsx';
import { routes as list } from '../list/routes.tsx';
import { currentPlans } from '../model/deriveList.ts';
import { newId, PortProvider } from '../port.ts';
import { routes as week } from '../week/routes.tsx';
import { clearSearch } from './search.ts';
import slot from './slot.tsx';

const TODAY = '2027-01-06';
const Provider = slot.Provider!;

afterEach(() => {
  cleanup();
  act(clearSearch);
});

function open(port: FakePort, path = '/offers') {
  const routes = [
    {
      element: (
        <Provider>
          <Outlet />
        </Provider>
      ),
      children: [...week, ...list, ...slot.routes],
    },
  ];
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <SlotsContext value={[slot]}>
      <PortProvider port={port} today={TODAY}>
        <RouterProvider router={router} />
      </PortProvider>
    </SlotsContext>,
  );
  return { router, user: userEvent.setup() };
}

const offer = (chain: string, id: string, title: string, priceCents: number, grams: number): Write => ({
  table: 'manual_offers',
  id,
  patch: {
    chain,
    title,
    priceCents,
    pack: { amount: grams, unit: 'g', loose: false },
    packCount: 1,
    packText: `${grams} g`,
    validFrom: '2027-01-04',
    validTo: '2027-01-09',
    condition: 'none',
    source: 'manual',
    fetchedAt: '2027-01-06T05:00:00.000Z',
  },
});

const checked = (chain: string): Write => ({
  table: 'manual_coverage',
  id: rowId('manual_coverage', { chain, validOn: TODAY }),
  patch: {
    chain,
    validOn: TODAY,
    status: 'complete',
    confirmed: true,
    checkedAt: '2027-01-06T05:00:00.000Z',
  },
});

const put = (port: FakePort, puts: Write[]) =>
  port.dispatch({ opId: crypto.randomUUID(), kind: 'rows', puts });

/** Cheap food that many dishes use, so that the week takes some of it. */
const OFFERS = [
  offer('aldi', 'o1', 'Speisezwiebeln', 39, 2500),
  offer('aldi', 'o2', 'Möhren', 29, 2500),
  offer('aldi', 'o3', 'Speisekartoffeln festkochend', 59, 2500),
  offer('aldi', 'o4', 'Eier', 89, 600),
  offer('aldi', 'o5', 'Haferflocken', 19, 500),
];

const compare = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: 'Compare shops' }));
  await user.click(await screen.findByRole('button', { name: 'Build' }));
  return screen.findByRole('button', { name: 'Use this plan' }, { timeout: 60_000 });
};

const text = () => document.body.textContent!.replace(/[\u2068\u2069]/g, '');
const plan = (port: FakePort) => currentPlans(port.getSnapshot()).at(-1);

// The comparison is real work, and the machine may be busy.
describe('comparing the shops', { timeout: 60_000 }, () => {
  it('answers without any offer, and says that every price is estimated', async () => {
    const port = createFakePort('real', { today: TODAY });
    const { user } = open(port);
    await compare(user);
    expect(text()).toContain('No offers are known for these shops, so every price is estimated.');
    expect(text()).toContain('The list is made for');
    // Nothing is claimed about another shop.
    expect(text()).not.toMatch(/food about|cheaper than at|together: about/);
    expect(plan(port)).toBeUndefined();
  });

  it('names the shop with the offers, and puts plan and list in place, with Undo', async () => {
    const port = createFakePort('real', { today: TODAY });
    await put(port, [...OFFERS, checked('aldi'), checked('kaufland')]);
    const { user, router } = open(port);
    const use = await compare(user);
    expect(text()).toContain('Go to Aldi');
    expect(text()).toMatch(/About €[\d.]+ at the till/);
    expect(text()).toMatch(/Kaufland: food about €[\d.]+ more/);
    expect(text()).toContain('Two shops: no pair saves about €8.00 or more.');
    await vi.waitFor(() => expect(use).toHaveProperty('disabled', false));
    await act(() => new Promise((done) => setTimeout(done, 600)));
    await user.click(use);

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/list'));
    const s = port.getSnapshot();
    const made = plan(port)!;
    expect(s.planInfo.get(made.id)?.chains).toEqual(['aldi']);
    const rows = s.list.filter((row) => row.weekPlanId === made.id);
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.filter((row) => row.list === 'week').every((row) => row.chain === 'aldi')).toBe(true);
    // The list takes the packs the comparison chose.
    const accepted = s.acceptedWeeks.get(made.id)!;
    const choices = accepted.choices as Record<string, { packs: unknown }>;
    for (const row of rows.filter((one) => one.list === 'week'))
      expect(row.packs).toEqual(choices[row.ingredientId!]?.packs);
    // The new page is drawn a moment after the address changed.
    await vi.waitFor(() => expect(text()).toMatch(/Planned items: about €[\d.]+/));
    expect(text()).toMatch(/Offer(, about)? €[\d.]+/);

    await act(() => new Promise((done) => setTimeout(done, 600)));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() => expect(plan(port)).toBeUndefined());
    expect(port.getSnapshot().list.filter((row) => row.weekPlanId === made.id)).toEqual([]);
    expect(port.getSnapshot().acceptedWeeks.size).toBe(0);
  });

  it("shows an offer in the shop's own words, and takes it back where it is another product", async () => {
    const port = createFakePort('real', { today: TODAY });
    // A size of egg box that no usual pack has: it shows whether the row follows the offer.
    const eggs1740 = offer('aldi', 'o4', 'Eier', 199, 1740);
    await put(port, [
      ...OFFERS.filter((o) => 'id' in o && o.id !== 'o4'),
      eggs1740,
      checked('aldi'),
      checked('kaufland'),
    ]);
    const personId = port.getSnapshot().me!;
    await port.dispatch({ opId: newId(), kind: 'setLabel', personId, label: 'gluten', on: true });
    const { user } = open(port);
    const use = await compare(user);
    expect(text()).toMatch(/Offers in this plan \(\d+\)/);
    expect(text()).toContain('Offer: Eier, 1740 g');
    expect(text()).toContain('Check the pack');
    await act(() => new Promise((done) => setTimeout(done, 600)));
    await user.click(use);
    await vi.waitFor(() => expect(text()).toMatch(/Planned items:/));

    const made = plan(port)!;
    const eggs = () =>
      port.getSnapshot().list.find((row) => row.ingredientId === 'egg' && row.weekPlanId === made.id)!;
    expect(eggs().packs[0]!.grams).toBe(1740);
    expect(text()).toContain('Offer: Eier, 1740 g');
    await act(() => new Promise((done) => setTimeout(done, 600)));
    await user.click(screen.getByRole('button', { name: /^More for \W?Ei,/ }));
    await act(() => new Promise((done) => setTimeout(done, 600)));
    await user.click(screen.getByRole('button', { name: 'Not this product' }));

    // Priced anew: no offer on that row any more, and the usual pack instead of the offered one.
    await vi.waitFor(() => expect(eggs().packs[0]!.grams).not.toBe(1740));
    expect([...port.getSnapshot().decisions.values()]).toMatchObject([{ verdict: 'never' }]);
    await vi.waitFor(() => expect(text()).not.toContain('Offer: Eier'));
  });

  it('does not accept an answer that the data has overtaken', async () => {
    const port = createFakePort('real', { today: TODAY });
    await put(port, [...OFFERS, checked('aldi'), checked('kaufland')]);
    const { user } = open(port);
    await compare(user);
    await act(() => put(port, [offer('kaufland', 'o9', 'Möhren', 9, 2500)]));
    expect(screen.getByRole('button', { name: 'Use this plan' })).toHaveProperty('disabled', true);
    expect(screen.getByText('Something changed. Compare again.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Compare again' }));
    await vi.waitFor(
      () => expect(screen.getByRole('button', { name: 'Use this plan' })).toHaveProperty('disabled', false),
      { timeout: 60_000 },
    );
  });

  it('can be cancelled, and leaves everything as it was', async () => {
    const port = createFakePort('real', { today: TODAY });
    const { user } = open(port);
    await user.click(await screen.findByRole('button', { name: 'Compare shops' }));
    await user.click(await screen.findByRole('button', { name: 'Build' }));
    await act(clearSearch);
    expect(await screen.findByRole('button', { name: 'Compare shops' })).toBeTruthy();
    expect(port.changes).toHaveLength(0);
  });

  it('leaves "Build a week" as it was where no shop is chosen', async () => {
    const port = createFakePort('real', { today: TODAY });
    await put(
      port,
      port.getSnapshot().shops.map((shop) => ({
        table: 'chains' as const,
        id: rowId('chains', { slug: shop.chain }),
        patch: { slug: shop.chain, enabled: false },
      })),
    );
    const { user } = open(port, '/week');
    await user.click(await screen.findByRole('button', { name: 'Build a week' }));
    const use = await screen.findByRole('button', { name: 'Use this week' }, { timeout: 30_000 });
    expect(within(use).getByText('Use this week')).toBeTruthy();
  });
});
