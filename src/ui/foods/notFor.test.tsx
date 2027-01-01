// privacy: sample-data. Robin and Kim and all their numbers are invented.
// A rule set in a running week: the planned dishes against it are named everywhere.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Label } from '../../domain/types.ts';
import { hideBar } from '../base/index.ts';
import { TAP_MS } from '../base/tapGuard.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { affectedMeals } from '../model/affected.ts';
import { addDays, mealKey, recipeLabels } from '../model/logic.ts';
import { PortProvider } from '../port.ts';
import slot from '../slot.tsx';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  hideBar();
});

function show(port: FakePort, path: string, today = FAKE_TODAY) {
  render(
    <PortProvider port={port} today={today}>
      <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: [path] })} />
    </PortProvider>,
  );
}
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u2066-\u2069]/g, '');
const text = () => plain(document.body.textContent);
const CAREFUL = 'Careful: not for Robin (Gluten)';
const rule = (port: FakePort, label: Label, on = true) =>
  port.dispatch({ opId: `${label}-${on}`, kind: 'setLabel', personId: 'person-a', label, on });
const affected = (port: FakePort) => affectedMeals(port.getSnapshot(), FAKE_TODAY);

/** Every meal of Robin's from today on whose dish has this label, worked out by hand. */
const expected = (port: FakePort, label: Label) => {
  const { plans, recipes, ingredients } = port.getSnapshot();
  return plans[0]!.meals
    .filter((m) => {
      const recipe = recipes.get(plans[0]!.batches.find((b) => b.id === m.batchId)?.recipeId ?? '');
      return m.personId === 'person-a' && m.date >= FAKE_TODAY && recipe
        ? recipeLabels(recipe, ingredients).includes(label)
        : false;
    })
    .map((m) => `${m.date} ${m.slot}`)
    .sort();
};

describe('the affected meals', () => {
  it.each(['gluten', 'lactose'] as const)('are all those with %s, of that person only', async (label) => {
    const port = createFakePort();
    expect(affected(port)).toEqual([]);
    await rule(port, label);
    const found = affected(port);
    expect(found.length).toBeGreaterThan(0);
    expect(found.map((a) => `${a.meal.date} ${a.meal.slot}`).sort()).toEqual(expected(port, label));
    expect(new Set(found.map((a) => a.meal.personId))).toEqual(new Set(['person-a']));
    await rule(port, label, false);
    expect(affected(port)).toEqual([]);
  });

  it('count food on the plate until the plan leaves it off', async () => {
    const port = createFakePort();
    const { plans, recipes } = port.getSnapshot();
    const plan = plans[0]!;
    const plate = plan.meals.flatMap((meal) => {
      const recipe = recipes.get(plan.batches.find((b) => b.id === meal.batchId)?.recipeId ?? '');
      const item = recipe?.items.find((i) => i.plate);
      return item && meal.date >= FAKE_TODAY && !meal.without?.length
        ? [{ meal, food: item.ingredientId }]
        : [];
    })[0]!;
    const { personId } = plate.meal;
    const set = [{ what: { ingredientId: plate.food }, when: 'always' as const }];
    await port.dispatch({ opId: 'x', kind: 'setAvoid', personId, set, clear: [] });
    const now = port.getSnapshot();
    const hit = affectedMeals(now, FAKE_TODAY).filter((a) => a.meal.personId === personId);
    expect(hit.find((a) => a.key === mealKey(plate.meal))?.leaveOut).toEqual([plate.food]);
    const without = now.plans.map((p) => ({
      ...p,
      meals: p.meals.map((m) =>
        m.personId === personId ? { ...m, without: [...(m.without ?? []), plate.food] } : m,
      ),
    }));
    const after = affectedMeals({ ...now, plans: without }, FAKE_TODAY);
    expect(after.filter((a) => a.leaveOut.length > 0)).toEqual([]);
  });

  it('include the lactose-free version of what somebody avoids', () => {
    const port = createFakePort('lactoseFree');
    const s = port.getSnapshot();
    const people = s.people.map((p) => ({
      ...p,
      avoids: [{ what: { ingredientId: 'yoghurt' }, when: 'always' as const }],
    }));
    const swapped = s.plans[0]!.batches.filter((b) => b.swaps?.['yoghurt']).map((b) => b.id);
    expect(swapped.length).toBeGreaterThan(0);
    const hit = affectedMeals({ ...s, people }, FAKE_TODAY).map((a) => a.batch.id);
    expect(hit.filter((id) => swapped.includes(id)).length).toBeGreaterThan(0);
  });
});

describe('gluten ticked in a running week', () => {
  it('names the dishes after "Update this week?" and leads to swapping them', async () => {
    const port = createFakePort();
    show(port, '/settings/person/person-a/rules');
    await userEvent.click(screen.getByRole('checkbox', { name: /^Gluten/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Update this week?' }));
    const sheet = within(screen.getByRole('dialog', { name: 'This week' }));
    const rows = within(sheet.getByRole('list', { name: 'These dishes no longer fit' })).getAllByRole(
      'listitem',
    );
    expect(rows).toHaveLength(new Set(affected(port).map((a) => a.batch.id)).size);
    for (const row of rows) expect(plain(row.textContent)).toContain(CAREFUL);
    await userEvent.click(sheet.getAllByRole('link', { name: /Dinner.*Swap/ })[0]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Swap' })).toBeTruthy();
    const best = within(screen.getByRole('list', { name: 'Best three' })).getAllByRole('button');
    const before = new Set(affected(port).map((a) => a.batch.id)).size;
    await userEvent.click(best[0]!);
    await waitFor(() => expect(new Set(affected(port).map((a) => a.batch.id)).size).toBe(before - 1));
  });

  it('is said by the week, the meal, the recipe, the cooking and the weighing page', async () => {
    const port = createFakePort();
    await rule(port, 'gluten');
    const { batch, recipe, meal } = affected(port).find((a) => !a.batch.cooked)!;
    show(port, '/week');
    const card = screen.getByRole('heading', { name: 'These dishes no longer fit' }).closest('section')!;
    expect(plain(card.textContent)).toContain(CAREFUL);
    expect(within(card).getByRole('button', { name: 'Fix' })).toBeTruthy();
    const day = document.querySelector<HTMLElement>(`section[data-date="${meal.date}"]`)!;
    if (meal.date !== FAKE_TODAY) await userEvent.click(within(day).getAllByRole('button')[0]!);
    const row = within(day)
      .getAllByRole('button')
      .find((b) => plain(b.textContent).includes(CAREFUL))!;
    await userEvent.click(row);
    expect(plain(screen.getByRole('dialog').textContent)).toContain(CAREFUL);
    for (const path of [
      `/recipe/${recipe.id}?batch=${batch.id}`,
      `/cook/${batch.id}`,
      `/weigh/${batch.id}`,
    ]) {
      cleanup();
      show(port, path);
      expect(text()).toContain(CAREFUL);
    }
    await rule(port, 'gluten', false);
    cleanup();
    show(port, `/cook/${batch.id}`);
    expect(text()).not.toContain('Careful');
  });

  it('is said of a dish of yesterday that nobody has cooked yet, but not of a cooked one', async () => {
    const port = createFakePort();
    const { plans, recipes, ingredients } = port.getSnapshot();
    const hasGluten = (id: string) => recipeLabels(recipes.get(id)!, ingredients).includes('gluten');
    const batch = plans[0]!.batches.find((b) => !b.cooked && hasGluten(b.recipeId))!;
    // The day after the last meal from that pot.
    const last = plans[0]!.meals.flatMap((m) => (m.batchId === batch.id ? [m.date] : [])).sort();
    const later = addDays(last.at(-1)!, 1);
    await rule(port, 'gluten');
    const paths = [`/recipe/${batch.recipeId}?batch=${batch.id}`, `/cook/${batch.id}`, `/weigh/${batch.id}`];
    for (const path of paths) {
      show(port, path, later);
      expect(text(), path).toContain(CAREFUL);
      cleanup();
    }
    // Nothing to swap or plan any more: the week does not ask for it.
    const now = port.getSnapshot();
    expect(affectedMeals(now, later).filter((a) => a.batch.id === batch.id)).toEqual([]);
    const cooked = now.plans.map((plan) => ({
      ...plan,
      batches: plan.batches.map((b) => (b.id === batch.id ? { ...b, cooked: true } : b)),
    }));
    const left = affectedMeals({ ...now, plans: cooked }, later, true);
    expect(left.filter((a) => a.batch.id === batch.id)).toEqual([]);
  });

  it('leads to the week when the bar is tapped after leaving the settings', async () => {
    const port = createFakePort();
    const router = createMemoryRouter(slot.routes, { initialEntries: ['/settings/person/person-a/rules'] });
    render(
      <PortProvider port={port} today={FAKE_TODAY}>
        <RouterProvider router={router} />
      </PortProvider>,
    );
    await userEvent.click(screen.getByRole('checkbox', { name: /^Gluten/ }));
    await screen.findByRole('button', { name: 'Update this week?' });
    await act(() => router.navigate('/list'));
    // The bar is new on that page: the double-tap guard takes no tap on it at once.
    await act(() => new Promise((ready) => setTimeout(ready, TAP_MS + 50)));
    await userEvent.click(screen.getByRole('button', { name: 'Update this week?' }));
    expect(await screen.findByRole('heading', { name: 'These dishes no longer fit' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Update this week?' })).toBeNull();
  });

  it('shows on the week at once when the other phone set it, before "Show"', async () => {
    const port = createFakePort();
    show(port, '/week');
    expect(text()).not.toContain('Careful');
    await act(() =>
      port.remote({ opId: 'r', kind: 'setLabel', personId: 'person-a', label: 'gluten', on: true }),
    );
    expect(text()).toContain(CAREFUL);
  });
});
