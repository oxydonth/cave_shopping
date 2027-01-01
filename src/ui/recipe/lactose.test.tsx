// What the pages say where somebody takes lactose-free: the version that was planned, and for food
// with little lactose and no version, to check the pack (docs/plans/lactose-free.md, step L3).
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hideBar } from '../base/index.ts';
import { TAP_MS } from '../base/tapGuard.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { addDays } from '../model/logic.ts';
import { PortProvider } from '../port.ts';
import slot from '../slot.tsx';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  hideBar();
});

function show(port: FakePort, path: string) {
  cleanup();
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: [path] })} />
    </PortProvider>,
  );
}
const text = () => (document.body.textContent ?? '').replace(/[\u2066-\u2069]/g, '');
const CHECK = 'Check what the pack says about lactose';
const NAMED = 'Mountain cheese: check what the pack says about lactose';

/** The other person of the fake household takes lactose-free; `fine`: what they have ticked. */
const household = (fine: 'ripened'[] = []) => {
  const port = createFakePort('lactoseFree');
  const answer = () =>
    port.dispatch({ opId: 'fine', kind: 'savePerson', id: 'person-b', patch: { lactoseFree: { fine } } });
  return { port, answer };
};
/** A pot still to cook of this dish, which the lactose-free person eats from. */
const potOf = (port: FakePort, recipeId: string) => {
  const plan = port.getSnapshot().plans[0]!;
  const batch = plan.batches.find(
    (b) =>
      b.recipeId === recipeId &&
      !b.cooked &&
      b.cookDate > FAKE_TODAY &&
      plan.meals.some((m) => m.batchId === b.id && m.personId === 'person-b'),
  )!;
  expect(batch, recipeId).toBeDefined();
  return batch;
};

describe('the version that was planned', () => {
  it('is on the recipe page of a pot and without one, when cooking and when weighing', async () => {
    const { port } = household();
    const pot = potOf(port, 'ash');
    expect(pot.swaps).toEqual({ yoghurt: 'yoghurt-lactose-free' });
    const pages = [`/recipe/ash?batch=${pot.id}`, '/recipe/ash', `/cook/${pot.id}`, `/weigh/${pot.id}`];
    for (const path of pages) {
      show(port, path);
      expect(text(), path).toContain('Laktosefreier Joghurt');
    }
    // Nobody takes lactose-free: the dish as it is written.
    show(createFakePort(), '/recipe/ash');
    expect(text()).toContain('Joghurt');
    expect(text()).not.toContain('Laktosefrei');
  });

  it('is named plainly on the shopping list', () => {
    const { port } = household();
    show(port, '/list');
    expect(screen.getByRole('checkbox', { name: /Laktosefreier Joghurt/ })).toBeTruthy();
  });

  it('is what "cooked" stores and takes from the fridge', async () => {
    const { port } = household();
    const pot = potOf(port, 'ash');
    show(port, `/cook/${pot.id}`);
    await userEvent.click(screen.getByRole('button', { name: 'Mark as cooked' }));
    await screen.findByText(/Cooked on/);
    const cooked = port.changes.find((change) => change.kind === 'cookBatch')!;
    expect(cooked).toMatchObject({ swaps: { [pot.id]: { yoghurt: 'yoghurt-lactose-free' } } });
    expect(port.getSnapshot().plans[0]!.batches.find((b) => b.id === pot.id)!.swaps).toEqual(pot.swaps);
  });
});

describe('the answer to "as planned?"', () => {
  it('stores with "cooked" what each pot holds', async () => {
    const { port } = household();
    // Days later: the planned dinners since then are asked about.
    const later = addDays(FAKE_TODAY, 3);
    render(
      <PortProvider port={port} today={later}>
        <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: ['/week'] })} />
      </PortProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(port.changes.some((change) => change.kind === 'cookBatch')).toBe(true));
    const cooked = port.changes.find((change) => change.kind === 'cookBatch')!;
    const { batches } = port.getSnapshot().plans[0]!;
    const marked = cooked.batches.map(({ batchId }) => batches.find((b) => b.id === batchId)!);
    expect(marked.some((batch) => batch.swaps)).toBe(true);
    expect(cooked.swaps).toEqual(Object.fromEntries(marked.map((b) => [b.id, b.swaps ?? {}])));
  });
});

describe('check the pack', () => {
  it('is said on the dish, when cooking and on the list', async () => {
    const { port, answer } = household();
    const pot = potOf(port, 'barley-risotto');
    await answer();
    for (const path of [
      `/recipe/barley-risotto?batch=${pot.id}`,
      `/cook/${pot.id}`,
      '/recipe/barley-risotto',
    ]) {
      show(port, path);
      expect(text(), path).toContain(NAMED);
    }
    show(port, '/list');
    const row = screen.getByRole('checkbox', { name: /Bergkäse/ }).closest('li')!;
    expect(within(row).getByText(CHECK)).toBeTruthy();
    expect(screen.getAllByText(CHECK)).toHaveLength(1);
  });

  it('is not said for what the person has ticked, nor where nobody takes lactose-free', async () => {
    const { port, answer } = household(['ripened']);
    const pot = potOf(port, 'barley-risotto');
    await answer();
    for (const on of [port, createFakePort()]) {
      for (const path of [`/recipe/barley-risotto?batch=${pot.id}`, `/cook/${pot.id}`, '/list']) {
        show(on, path);
        expect(text(), path).not.toContain('pack says about lactose');
      }
    }
  });

  it('waits on the list until the other phone’s change is asked for, so that no row moves', async () => {
    const { port } = household(['ripened']);
    show(port, '/list');
    await act(() =>
      port.remote({
        opId: 'theirs',
        kind: 'savePerson',
        id: 'person-b',
        patch: { lactoseFree: { fine: [] } },
      }),
    );
    expect(screen.queryByText(CHECK)).toBeNull();
    // The page takes no tap right after something came up.
    await new Promise((done) => setTimeout(done, TAP_MS));
    await userEvent.click(screen.getByRole('button', { name: /change/ }));
    await waitFor(() => expect(screen.getByText(CHECK)).toBeTruthy());
  });
});
