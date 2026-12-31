// The recipe and cooking pages, also with every built-in recipe.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { SlotsContext } from '../../app/slot-context.ts';
import type { AppSlot } from '../../app/slot-types.ts';
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { formatWeight } from '../../i18n/format.ts';
import { itemsForBatch } from '../model/logic.ts';
import { PortProvider, type AppPort, type Snapshot } from '../port.ts';
import slot from '../slot.tsx';
import { stepsOf } from './Amounts.tsx';
import { MarkCooked } from './MarkCooked.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** A Saturday dinner that is still to be cooked, for both people. */
const BATCH = 'plan-1-6-dinner';

/** The fake port with the real catalogue, the batch made of `recipeId`. */
function withRecipe(recipeId: string, port: FakePort = createFakePort()): AppPort {
  let from: Snapshot | null = null;
  let made: Snapshot;
  return {
    ...port,
    getSnapshot: () => {
      const s = port.getSnapshot();
      if (s !== from) {
        from = s;
        made = {
          ...s,
          recipes: new Map([...s.recipes, ...recipes]),
          ingredients: new Map([...s.ingredients, ...ingredients]),
          plans: s.plans.map((p) => ({
            ...p,
            batches: p.batches.map((b) => (b.id === BATCH ? { ...b, recipeId } : b)),
          })),
        };
      }
      return made;
    },
  };
}

const show = (port: AppPort, path: string) =>
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: [path] })} />
    </PortProvider>,
  );

const text = () => document.body.textContent!;

describe('every built-in recipe', () => {
  it.each([...recipes.keys()])('%s: each food, step and safety text is there', (id) => {
    const port = withRecipe(id);
    const s = port.getSnapshot();
    const plan = s.plans[0]!;
    const items = itemsForBatch(plan, BATCH, s.recipes, s.ingredients);
    for (const path of [`/recipe/${id}?batch=${BATCH}`, `/recipe/${id}`, `/cook/${BATCH}`]) {
      show(port, path);
      expect(text()).not.toMatch(/[{}]|NaN|undefined|left out|(^|\D)0\sg/);
      // The words of each step around its amounts, nothing cut off.
      for (const step of recipes.get(id)!.steps) {
        const words = step.split(/\{[^}]*\}/).at(-1)!;
        expect(text()).toContain(words);
      }
      cleanup();
    }
    show(port, `/recipe/${id}?batch=${BATCH}`);
    // Every amount of the recipe page is the one of `itemsForBatch`.
    for (const item of items) {
      const rows = screen
        .getAllByText(s.ingredients.get(item.ingredientId)!.name.de)
        .map((name) => name.closest('li')!.textContent);
      expect(rows.join()).toContain(formatWeight(item.grams));
    }
  });
});

describe('cooking', () => {
  it('writes amounts into the steps and keeps ticks on the phone', async () => {
    const port = withRecipe('ghormeh-sabzi');
    show(port, `/cook/${BATCH}`);
    const steps = () => within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('button');
    expect(steps()[1]!.textContent).toMatch(/Fry Onion.* \(\d+\sg\) in Rapeseed oil/);
    await userEvent.click(steps()[1]!);
    expect(steps()[1]!.getAttribute('aria-pressed')).toBe('true');
    cleanup();
    show(port, `/cook/${BATCH}`);
    expect(steps().map((b) => b.getAttribute('aria-pressed'))).toEqual(
      steps().map((_, n) => String(n === 1)),
    );
    expect(text()).toContain('Your phone may turn the screen off.');
  });

  it('says when the amounts changed since the cook started', async () => {
    const port = createFakePort();
    show(port, `/cook/${BATCH}`);
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    const plan = port.getSnapshot().plans[0]!;
    await port.remote({
      opId: 'more',
      kind: 'savePlan',
      plan: {
        ...plan,
        batches: plan.batches.map((b) => (b.id === BATCH ? { ...b, scale: b.scale * 2 } : b)),
      },
      chains: [],
    });
    show(port, `/cook/${BATCH}`);
    expect(screen.getByRole('alert').textContent).toContain('portions were changed');
    await userEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('marks a batch as cooked once, with the food it takes', async () => {
    const port = createFakePort();
    show(port, `/cook/${BATCH}`);
    await userEvent.click(screen.getByRole('button', { name: 'Mark as cooked' }));
    expect(port.changes).toHaveLength(1);
    expect(port.changes[0]).toMatchObject({
      kind: 'cookBatch',
      batches: [{ batchId: BATCH }],
      logs: [{ batchId: BATCH, group: '', cookedOn: FAKE_TODAY }],
    });
    expect(screen.queryByRole('button', { name: 'Mark as cooked' })).toBeNull();
    expect(text()).toContain('Cooked on');
  });

  it('counts once when the other phone was first', async () => {
    const port = createFakePort();
    show(port, `/cook/${BATCH}`);
    await act(() =>
      port.remote({
        opId: 'other',
        kind: 'cookBatch',
        batches: [{ batchId: BATCH, uses: [] }],
        logs: [{ batchId: BATCH, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null }],
      }),
    );
    expect(screen.queryByRole('button', { name: 'Mark as cooked' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Show portions' })).toBeTruthy();
    cleanup();
    show(port, `/recipe/adas-polo?batch=${BATCH}`);
    expect(screen.getByRole('link', { name: 'Show portions' }).getAttribute('href')).toBe(`/weigh/${BATCH}`);
  });
});

describe('mark as cooked, also in the meal sheet', () => {
  const panels: AppSlot[] = [
    {
      id: 'progress',
      routes: [],
      nav: [],
      panels: { MealExtras: [{ Component: ({ date }) => <p>How was it? {date}</p> }] },
    },
  ];
  const button = (port: FakePort, batchId: string) =>
    render(
      <SlotsContext value={panels}>
        <PortProvider port={port} today={FAKE_TODAY}>
          <MarkCooked batchId={batchId} />
        </PortProvider>
      </SlotsContext>,
    );

  it('asks how it was right after, and for three days', async () => {
    const port = createFakePort('yesterday');
    // Sunday's dinner, marked on Wednesday: it counts for Sunday, too long ago to ask.
    button(port, 'plan-1-0-dinner');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as cooked' }));
    expect(port.changes[0]).toMatchObject({ logs: [{ cookedOn: '2027-01-03' }] });
    expect(text()).toContain('Cooked on');
    expect(text()).not.toContain('How was it?');
    cleanup();
    button(port, 'plan-1-2-dinner');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as cooked' }));
    expect(text()).toContain('How was it? 2027-01-05');
  });
});

it('keeps the amount in a step when a food was swapped for another version', () => {
  const recipe = recipes.get('ghormeh-sabzi')!;
  const swapped = [{ ingredientId: 'leek', insteadOf: 'onion', grams: 150 }];
  render(<p>{stepsOf(recipe, swapped, ingredients)[1]}</p>);
  expect(text()).toMatch(/Fry Leek \(\u2068?150\sg/);
});
