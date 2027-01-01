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
import { addDays, mealKey } from '../model/logic.ts';
import { swapPath } from '../paths.ts';
import { PortProvider } from '../port.ts';
import slot from '../slot.tsx';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  hideBar();
});

function show(port: FakePort, path: string, today = FAKE_TODAY) {
  cleanup();
  render(
    <PortProvider port={port} today={today}>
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

// Each of these walks through several screens, and a fresh one ignores taps for half a second.
describe('the ordinary one taken', { timeout: 20_000 }, () => {
  const ONLY = 'Only the ordinary one there?';
  const TAKE = 'Take the ordinary one anyway';
  const BACK = 'Got the lactose-free one after all';
  const NOT_FOR = /Careful: (not for|leave out for) /;
  /** The page takes no tap right after something came up. */
  const soon = () => new Promise((done) => setTimeout(done, TAP_MS));
  const tap = async (name: string | RegExp, role: 'button' | 'link' = 'button') => {
    await soon();
    await userEvent.click(screen.getByRole(role, { name }));
  };
  const sheet = async () => {
    const { port, answer } = household(['ripened']);
    await answer();
    show(port, '/list');
    await tap(/^More for .?Laktosefreier Joghurt/);
    await tap(ONLY);
    return port;
  };
  const pots = (port: FakePort) => port.getSnapshot().plans[0]!.batches;
  const bought = (port: FakePort) => pots(port).filter((batch) => batch.ordinary);

  it('says first what it means, then offers the choices in their order, none chosen', async () => {
    const port = await sheet();
    const dialog = screen.getByRole('dialog');
    const said = text();
    expect(said).toMatch(/If you take the ordinary one:“[^”]+” on \w+[^.]* has yoghurt with lactose in it\./);
    expect(said).not.toContain('Then');
    expect(said).toMatch(/(Not for|Leave it off the plate for) /);
    // Three buttons; the ways around one dish are links under what is said about it.
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((one) => (one.getAttribute('aria-label') ?? one.textContent!).replace(/[\u2066-\u2069]/g, '')),
    ).toEqual(['Leave it open and look elsewhere', 'Take the ordinary one anyway', 'Close']);
    const links = within(dialog).getAllByRole('link');
    expect(links.some((link) => /eats something else/.test(link.textContent!))).toBe(true);
    for (const link of links) {
      const dish = /instead of “([^”]+)”/.exec(link.textContent!.replace(/[\u2066-\u2069]/g, ''))?.[1];
      const above = link.parentElement!.querySelector('p')!.textContent!.replace(/[\u2066-\u2069]/g, '');
      expect(above).toContain(dish ? `“${dish}”` : 'Not for');
    }
    expect(dialog.querySelector('[aria-pressed="true"], [aria-checked="true"], :checked')).toBeNull();
    expect(bought(port)).toEqual([]);
  });

  it('offers no other dish that needs what is not to be had', async () => {
    const port = await sheet();
    for (const link of within(screen.getByRole('dialog')).getAllByRole('link'))
      expect(link.getAttribute('href')).toContain('soldout=yoghurt-lactose-free');
    // A lunch for which the soup with yoghurt would otherwise be offered.
    const plan = port.getSnapshot().plans[0]!;
    const meal = plan.meals.find(
      (m) =>
        m.personId === 'person-b' &&
        m.slot === 'lunch' &&
        m.date > FAKE_TODAY &&
        plan.batches.some((b) => b.id === m.batchId && b.recipeId === 'lentil-soup'),
    )!;
    const offered = (soldOut?: string) => {
      show(port, swapPath({ mealKey: mealKey(meal), ...(soldOut && { soldOut }) }));
      return [...document.querySelectorAll('ul[aria-label] li')].map((li) => li.textContent!);
    };
    const soup = (rows: string[]) => rows.filter((row) => row.includes('Herb and noodle soup'));
    expect(soup(offered())).toHaveLength(1);
    const left = offered('yoghurt-lactose-free');
    expect(left.length).toBeGreaterThan(0);
    expect(soup(left)).toEqual([]);
  });

  it('leaves everything as it was when it is left open', async () => {
    const port = await sheet();
    const before = port.changes.length;
    await tap('Leave it open and look elsewhere');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(port.changes.length).toBe(before);
    expect(screen.getByRole('checkbox', { name: /Laktosefreier Joghurt/ })).toBeTruthy();
  });

  it('warns at once on the list, the week, the dish and when cooking, and one Undo takes it back', async () => {
    const port = await sheet();
    const held = pots(port);
    await tap(TAKE);
    await waitFor(() => expect(bought(port).length).toBeGreaterThan(0));
    // On the list without asking: this person did it.
    await waitFor(() => expect(text()).toContain('These dishes no longer fit'));
    expect(text()).toMatch(NOT_FOR);
    expect(screen.queryByRole('checkbox', { name: /Laktosefreier Joghurt/ })).toBeNull();
    const pot = bought(port).find((batch) =>
      port.getSnapshot().plans[0]!.meals.some((m) => m.batchId === batch.id && m.personId === 'person-b'),
    )!;
    for (const path of ['/week', `/recipe/${pot.recipeId}?batch=${pot.id}`, `/cook/${pot.id}`]) {
      show(port, path);
      expect(text(), path).toMatch(NOT_FOR);
    }
    // Cooking records the ordinary one.
    await tap('Mark as cooked');
    await screen.findByText(/Cooked on/);
    const cooked = port.changes.find((change) => change.kind === 'cookBatch')!;
    expect(cooked.swaps?.[pot.id]?.yoghurt).toBeUndefined();

    show(createFakePort(), '/list');
    const second = await sheet();
    await tap(TAKE);
    await waitFor(() => expect(bought(second).length).toBeGreaterThan(0));
    await tap('Undo');
    await waitFor(() => expect(bought(second)).toEqual([]));
    expect(pots(second).map((batch) => batch.swaps)).toEqual(held.map((batch) => batch.swaps));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Laktosefreier Joghurt/ })).toBeTruthy());
  });

  it('is said at the dish with the way back, which plans the version again', async () => {
    const port = await sheet();
    await tap(TAKE);
    await waitFor(() => expect(bought(port).length).toBeGreaterThan(0));
    const [pot] = bought(port);
    for (const path of [`/recipe/${pot!.recipeId}?batch=${pot!.id}`, `/cook/${pot!.id}`]) {
      show(port, path);
      expect(text(), path).toContain('Bought with lactose for this dish: Yoghurt');
      expect(screen.getByRole('button', { name: BACK })).toBeTruthy();
      // Before the tap: one pack is for several dishes, and all of them are named.
      const said = text().slice(text().indexOf('This is for '));
      for (const batch of bought(port))
        expect(said, path).toContain(`“${port.getSnapshot().recipes.get(batch.recipeId)!.title.en}” on `);
    }
    await tap(BACK);
    await waitFor(() => expect(bought(port)).toEqual([]));
    expect(pots(port).find((b) => b.id === pot!.id)!.swaps).toEqual({ yoghurt: 'yoghurt-lactose-free' });
    expect(text()).not.toContain('Bought with lactose');
    expect(text()).not.toMatch(NOT_FOR);
  });

  it('names those dishes in "⋯" of the ordinary row as well', async () => {
    const port = await sheet();
    await tap(TAKE);
    await waitFor(() => expect(bought(port).length).toBeGreaterThan(0));
    show(port, '/list');
    // What was taken is in the trolley.
    await tap(/^In the trolley/);
    await tap(/^More for .?Joghurt/);
    const dialog = screen.getByRole('dialog').textContent!.replace(/[\u2066-\u2069]/g, '');
    expect(dialog).toContain('This is for “');
    expect(screen.getByRole('button', { name: BACK })).toBeTruthy();
  });

  it('is said with the question about yesterday', async () => {
    const port = await sheet();
    await tap(TAKE);
    await waitFor(() => expect(bought(port).length).toBeGreaterThan(0));
    const plan = port.getSnapshot().plans[0]!;
    const pot = bought(port).find((batch) =>
      plan.meals.some((m) => m.batchId === batch.id && m.personId === 'person-b' && !m.without?.length),
    )!;
    show(port, '/week', addDays(pot.cookDate, 1));
    const title = port.getSnapshot().recipes.get(pot.recipeId)!.title.en;
    const card = screen.getByRole('heading', { name: /as planned\?/ }).parentElement!;
    expect(card.textContent!.replace(/[\u2066-\u2069]/g, '')).toMatch(NOT_FOR);
    expect(card.textContent).toContain(title);
  });
});
