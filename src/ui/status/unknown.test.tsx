// privacy: sample-data. Robin and Kim and all their numbers are invented.
// A dish that this phone does not know (WP-4): named everywhere, and nothing made up.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { unknownMeals } from '../model/unknown.ts';
import { PortProvider, type Snapshot } from '../port.ts';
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

function open(path: string, port: FakePort = createFakePort('unknownDish')) {
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: [path] })} />
    </PortProvider>,
  );
  return port;
}
const plain = (s: string | null | undefined) =>
  (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');
const ALLERGENS = 'Allergens unknown: check before eating.';
const FOOD = 'Its food may be missing from the shopping list.';
const meals = (port: FakePort) => {
  const s = port.getSnapshot();
  return unknownMeals(s, s.plans, FAKE_TODAY);
};

/** The same port, but one food of that dish is not here: the dish has a name. */
function withoutFood(): { port: FakePort; name: string } {
  const port = createFakePort();
  const real = port.getSnapshot;
  const plan = real().plans[0]!;
  const batch = plan.batches.find((b) => b.cookDate > FAKE_TODAY && b.id.endsWith('dinner'))!;
  const recipe = real().recipes.get(batch.recipeId)!;
  const odd = { ...recipe, items: [...recipe.items, { ingredientId: 'not-here', grams: 100 }] };
  let last: Snapshot | null = null;
  let view: Snapshot;
  const getSnapshot = () => {
    const now = real();
    if (now !== last) {
      last = now;
      view = { ...now, recipes: new Map([...now.recipes, [recipe.id, odd as typeof recipe]]) };
    }
    return view;
  };
  return { port: { ...port, getSnapshot }, name: recipe.title.en };
}

describe('an unknown dish', () => {
  it('is named by its day on the week, with what is not known, and leads to other dishes', async () => {
    const port = open('/week');
    const [meal] = meals(port);
    const card = within(
      screen.getByRole('heading', { name: 'This phone does not know 1 dish' }).closest('section')!,
    );
    expect(plain(card.getByRole('link').textContent)).toBe('Thursday (Dinner)Swap');
    expect(card.getByText(ALLERGENS)).toBeTruthy();
    expect(card.getByText(FOOD)).toBeTruthy();
    const day = document.querySelector<HTMLElement>(`[data-date="${meal!.date}"]`)!;
    const header = within(day).getAllByRole('button')[0]!;
    expect(plain(header.textContent)).toContain('Unknown dish');
    expect(plain(header.textContent)).toMatch(/Robin over [\d,]+ kcal/);
    await click(header);
    const row = within(day)
      .getAllByRole('button')
      .find((b) => plain(b.textContent).includes('DinnerUnknown dish'))!;
    expect(plain(row.textContent)).toContain(`${ALLERGENS}${FOOD}`);
    expect(plain(row.textContent)).toContain('calories unknown');
    expect(plain(row.textContent)).not.toContain('0 kcal');
    // No target is missed because of calories nobody knows.
    expect(plain(day.textContent)).toMatch(/Robin: over [\d,]+ kcal, as one dish is unknown/);
    expect(plain(day.textContent)).not.toContain('under target');
    await click(row);
    const sheet = screen.getByRole('dialog', { name: 'Unknown dish' });
    expect(sheet.textContent).toContain(ALLERGENS);
    expect(sheet.textContent).toContain(FOOD);
    expect(sheet.textContent).not.toContain('kcal');
    expect(within(sheet).getByRole('link', { name: 'Choose a dish' })).toBeTruthy();
  });

  it('is named on the list, and news of one waits like all news', async () => {
    const port = createFakePort();
    open('/list', port);
    expect(screen.queryByText(FOOD)).toBeNull();
    const plan = port.getSnapshot().plans[0]!;
    const batches = plan.batches.map((b) =>
      b.cookDate > FAKE_TODAY && b.id.endsWith('dinner') ? { ...b, recipeId: 'newer' } : b,
    );
    await act(() => port.remote({ opId: 'r', kind: 'savePlan', plan: { ...plan, batches }, chains: [] }));
    expect(screen.queryByText(FOOD)).toBeNull();
    await click(await screen.findByRole('button', { name: /Show/ }));
    expect(screen.getByText(FOOD)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Show/ })).toBeNull();
  });

  it('gives the swap page no change of calories to show', async () => {
    const port = createFakePort('unknownDish');
    const [meal] = meals(port);
    open(`/week/swap?meal=${encodeURIComponent(meal!.mealKey)}`, port);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Unknown dish');
    expect(screen.getByText(ALLERGENS)).toBeTruthy();
    const best = within(screen.getByRole('list', { name: 'Best three' })).getAllByRole('button');
    for (const row of best) {
      expect(plain(row.textContent)).toMatch(/Robin [\d,]+ kcal/);
      expect(plain(row.textContent)).not.toMatch(/same|[+−]\d/);
    }
    await click(best[0]!);
    expect(meals(port)).toEqual([]);
  });

  it('has its name where only a food of it is unknown, and breaks no page', async () => {
    const { port, name } = withoutFood();
    const [meal] = meals(port);
    expect(meal!.recipe!.title.en).toBe(name);
    for (const path of [
      '/week',
      '/list',
      '/status',
      `/week/swap?meal=${encodeURIComponent(meal!.mealKey)}`,
    ]) {
      open(path, port);
      expect(plain(document.body.textContent)).toContain(name);
      expect(screen.getAllByText(ALLERGENS).length).toBeGreaterThan(0);
      cleanup();
    }
    for (const path of [`/cook/${meal!.batchId}`, `/weigh/${meal!.batchId}`]) {
      open(path, port);
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      cleanup();
    }
  });
});
