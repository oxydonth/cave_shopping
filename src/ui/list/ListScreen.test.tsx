// @vitest-environment jsdom
// The everyday way: ticking, adding, amounts, "Done shopping", and both phones at once.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListItem } from '../../domain/types.ts';
import { rowId } from '../../sync/ids.ts';
import { createFakePort, FAKE_TODAY, type FakePort, type Scenario } from '../fake/index.tsx';
import { hideBar } from '../base/index.ts';
import { newId, PortProvider } from '../port.ts';
import { LINGER_MS } from './linger.ts';
import { ListScreen } from './ListScreen.tsx';
// The port derives the list after each change, as in the app.
import './routes.tsx';

afterEach(() => {
  cleanup();
  hideBar();
  vi.useRealTimers();
});

function open(scenario: Scenario = 'week') {
  // Time goes by as usual, and `settled` jumps ahead.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const port = createFakePort(scenario);
  const view = render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <MemoryRouter>
        <ListScreen />
      </MemoryRouter>
    </PortProvider>,
  );
  return { port, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }), view };
}

const rowOf = (port: FakePort, ingredientId: string): ListItem =>
  port.getSnapshot().list.find((r) => r.ingredientId === ingredientId)!;
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const boxes = () => screen.queryAllByRole('checkbox').map((b) => b.closest('label')!.textContent);
const trolley = () => screen.queryByRole('list', { name: /In the trolley/ });
const ids = (port: FakePort) => port.changes.flatMap((c) => (c.kind === 'checkItem' ? [c.itemId] : []));
/** The moment after a tick in which the row stays where it is. */
const settled = () => act(() => vi.advanceTimersByTimeAsync(LINGER_MS));
const trolleyButton = () => screen.getByRole('button', { name: /In the trolley/ });
const names = () => boxes().map((text) => text!.split(' ')[0]);
/** The other phone's change, and the screen's reaction to it. */
const other = (port: FakePort, change: Parameters<FakePort['remote']>[0]) => act(() => port.remote(change));
const tickRemotely = (port: FakePort, id: string) => {
  const row = port.getSnapshot().list.find((r) => r.id === id)!;
  return other(port, { opId: newId(), kind: 'checkItem', itemId: id, packs: row.packs });
};
const typed = (text: string): ListItem => ({
  id: newId(),
  ingredientId: null,
  text,
  packs: [],
  chain: null,
  list: 'week',
  checked: false,
  checkedPacks: null,
  finished: null,
  part: 1,
  neededGrams: null,
  source: 'manual',
  weekPlanId: 'plan-1',
});

describe('the list', () => {
  it('goes through the shop aisle by aisle, German names first', () => {
    open();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.slice(0, 3)).toEqual([
      'Obst und Gemüse · Fruit and vegetables',
      'Brot und Backwaren · Bread and rolls',
      'Fleisch und Wurst · Meat and sausages',
    ]);
    const produce = screen.getByRole('list', { name: /Obst und Gemüse/ });
    const first = within(produce).getAllByRole('checkbox')[0]!.closest('label')!;
    expect(first.textContent).toMatch(/^Äpfel Apples/);
  });

  it('ticks the two things that were shown at two neighbouring places, tapped quickly', async () => {
    const { port, user } = open();
    const at = (n: number) => screen.getAllByRole('checkbox')[n]!;
    const shown = [0, 1].map((n) =>
      at(n).closest('li')!.querySelector('[data-row]')!.getAttribute('data-row'),
    );
    await user.click(at(0));
    await user.click(at(1));
    expect(ids(port)).toEqual(shown);
    // Both stay, struck through, and nothing pops up under the finger.
    expect([at(0), at(1)].map((b) => (b as HTMLInputElement).checked)).toEqual([true, true]);
    expect(trolley()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('waits a moment after the last tick, then moves them into the closed trolley', async () => {
    const { port, user } = open();
    const rows = boxes().length;
    await user.click(box(/Möhren/));
    await act(() => vi.advanceTimersByTimeAsync(LINGER_MS * 0.6));
    await user.click(box(/Eier/));
    await act(() => vi.advanceTimersByTimeAsync(LINGER_MS * 0.6));
    expect(boxes()).toHaveLength(rows);
    await settled();
    expect(boxes()).toHaveLength(rows - 2);
    expect(trolleyButton().textContent).toContain('In the trolley (2)');
    expect(trolleyButton().getAttribute('aria-expanded')).toBe('false');
    await user.click(trolleyButton());
    expect(within(trolley()!).getAllByRole('checkbox')).toHaveLength(2);
    expect(ids(port)).toHaveLength(2);
  });

  it('names the meals a thing is bought for', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: /More for .Möhren/ }));
    const meals = within(screen.getByRole('list', { name: 'Bought for' })).getAllByRole('listitem');
    expect(meals.length).toBeGreaterThan(0);
    for (const meal of meals) {
      // `.`: the isolates around a filled-in word.
      expect(meal.textContent).toMatch(/^(.\w+day. .(breakfast|lunch|snack|dinner).(, )?)+: \S/);
    }
  });

  it('ticks with one tap, moves the row into the trolley, and Undo takes it back', async () => {
    const { port, user } = open();
    const row = rowOf(port, 'carrot');
    await user.click(box(/Möhren/));
    expect(port.changes.at(-1)).toMatchObject({ kind: 'checkItem', itemId: row.id, packs: row.packs });
    await settled();
    await user.click(trolleyButton());
    expect(within(trolley()!).getByRole('checkbox', { name: /Möhren/ })).toHaveProperty('checked', true);
    expect(screen.getByText('In the trolley (1)')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(trolley()).toBeNull();
    expect(box(/Möhren/).checked).toBe(false);
  });

  it('unticks from the trolley', async () => {
    const { port, user } = open();
    await user.click(box(/Möhren/));
    await settled();
    await user.click(trolleyButton());
    await user.click(box(/Möhren/));
    await settled();
    expect(port.changes.at(-1)).toMatchObject({ kind: 'checkItem', packs: null });
    expect(trolley()).toBeNull();
  });

  it('adds typed things one after the other, on the first open trip', async () => {
    const { port, user } = open();
    await user.click(screen.getByRole('button', { name: '+ Add' }));
    await user.type(screen.getByRole('textbox'), 'Spülmittel{Enter}');
    await user.type(screen.getByRole('textbox'), '  Batterien {Enter}');
    await user.type(screen.getByRole('textbox'), '   {Enter}');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    const own = port.getSnapshot().list.filter((r) => r.source === 'manual');
    expect(own.map((r) => r.text).sort()).toEqual(['Batterien', 'Spülmittel']);
    expect(own.every((r) => r.weekPlanId === 'plan-1' && r.list === 'week')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Your own entries' })).toBeTruthy();
    expect(box(/Spülmittel/)).toBeTruthy();
  });

  it('changes and removes a typed entry, with Undo', async () => {
    const { port, user } = open();
    await act(() => port.dispatch({ opId: 'a', kind: 'saveItems', add: [typed('Kerzen')], remove: [] }));
    await user.click(screen.getByRole('button', { name: /More for .Kerzen/ }));
    const field = screen.getByRole('textbox');
    await user.clear(field);
    await user.type(field, '2 Kerzen');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(box(/2 Kerzen/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /More for .2 Kerzen/ }));
    await user.click(screen.getByRole('button', { name: 'Remove from the list' }));
    expect(screen.queryByRole('checkbox', { name: /Kerzen/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(box(/2 Kerzen/)).toBeTruthy();
  });

  it('takes the amount really taken: that many packs, ticked', async () => {
    const { port, user } = open();
    const row = rowOf(port, 'egg');
    await user.click(screen.getByRole('button', { name: /More for .Eier/ }));
    expect(screen.getByText(/^The week needs .*eggs/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Less: .*Pack of .*6 eggs/ }));
    await user.click(screen.getByRole('button', { name: 'Got this' }));
    const count = row.packs[0]!.count - 1;
    expect(port.changes.at(-1)).toMatchObject({
      kind: 'checkItem',
      packs: [{ grams: 360, count }],
    });
    // What the row asked for is unchanged, and the pack not taken is a row of its own.
    const eggs = port.getSnapshot().list.filter((r) => r.ingredientId === 'egg');
    expect(eggs.find((r) => r.id === row.id)!.packs).toEqual(row.packs);
    expect(eggs.find((r) => r.id !== row.id)).toMatchObject({
      checked: false,
      part: 11,
      packs: [{ grams: 360, count: 1 }],
    });
    await settled();
    await user.click(trolleyButton());
    expect(within(trolley()!).getByRole('checkbox', { name: /Eier/ })).toBeTruthy();
  });

  it('puts the trolley away after asking for the shop once', async () => {
    const { port, user } = open();
    const done = screen.getByRole<HTMLButtonElement>('button', { name: 'Done shopping' });
    expect(done.disabled).toBe(true);
    const rows = boxes().length;
    await user.click(box(/Möhren/));
    await user.click(box(/Eier/));
    await user.click(screen.getByRole('button', { name: 'Done shopping (2)' }));
    await user.click(screen.getByRole('button', { name: 'Aldi' }));
    const change = port.changes.at(-1)!;
    expect(change).toMatchObject({ kind: 'finishShopping', on: FAKE_TODAY });
    expect(change.kind === 'finishShopping' && change.items.map((i) => i.chain)).toEqual(['aldi', 'aldi']);
    expect(boxes()).toHaveLength(rows - 2);
    expect(trolley()).toBeNull();
    expect(port.getSnapshot().stock.filter((s) => s.ingredientId === 'egg')).toHaveLength(
      rowOf(port, 'egg').packs[0]!.count,
    );
    // Undo: back in the trolley, as before "Done shopping".
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(trolleyButton().textContent).toContain('In the trolley (2)');
  });

  it('asks for no shop while no shop is on', async () => {
    const { port, user } = open();
    const puts = port.getSnapshot().shops.map((shop) => ({
      table: 'chains' as const,
      id: rowId('chains', { slug: shop.chain }),
      patch: { enabled: false },
    }));
    await act(() => port.dispatch({ opId: 'off', kind: 'rows', puts }));
    expect(port.getSnapshot().shops.some((s) => s.isOn)).toBe(false);
    await user.click(box(/Möhren/));
    await user.click(screen.getByRole('button', { name: 'Done shopping (1)' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(port.changes.at(-1)).toMatchObject({ kind: 'finishShopping', items: [{ chain: null }] });
  });

  it('asks nothing when the rows have their shops, and shows one section per shop', async () => {
    const { port, user } = open('twoShops');
    expect(screen.getByRole('heading', { level: 2, name: 'Aldi' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Kaufland' })).toBeTruthy();
    await user.click(box(/Möhren/));
    await user.click(screen.getByRole('button', { name: 'Done shopping (1)' }));
    expect(port.changes.at(-1)!.kind).toBe('finishShopping');
  });
});

describe('both phones shopping at once', () => {
  it('shows the other phone’s tick at once and in its place', async () => {
    const { port } = open();
    const before = names();
    await tickRemotely(port, rowOf(port, 'carrot').id);
    expect(box(/Möhren/).checked).toBe(true);
    expect(names()).toEqual(before);
    expect(trolley()).toBeNull();
    expect(screen.queryByRole('button', { name: /Show/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Done shopping (1)' })).toBeTruthy();
  });

  it('keeps the other phone’s tick in place when the list is derived again with it', async () => {
    const { port, user } = open();
    const before = names();
    const row = rowOf(port, 'egg');
    // One pack fewer than asked: the rest becomes a row of its own.
    const packs = [{ grams: 360, count: row.packs[0]!.count - 1 }];
    await other(port, { opId: newId(), kind: 'checkItem', itemId: row.id, packs });
    expect(box(/Eier/).checked).toBe(true);
    expect(names()).toEqual(before);
    expect(trolley()).toBeNull();
    // "Show" catches up: the ticked row goes to the trolley, the rest row is there.
    await user.click(screen.getByRole('button', { name: '1 change · Show' }));
    expect(box(/Eier/).checked).toBe(false);
    expect(trolleyButton().textContent).toContain('(1)');
  });

  it('holds everything else back until "Show"', async () => {
    const { port, user } = open();
    await act(() => port.dispatch({ opId: 'a', kind: 'saveItems', add: [typed('Seife')], remove: [] }));
    const soap = port.getSnapshot().list.find((r) => r.text === 'Seife')!;
    // This phone's own change is over before the other's arrives.
    await act(() => vi.advanceTimersByTimeAsync(1));
    const before = boxes();
    const carrot = rowOf(port, 'carrot');
    await other(port, { opId: newId(), kind: 'saveItems', add: [typed('Kerzen')], remove: [] });
    await other(port, {
      opId: newId(),
      kind: 'rows',
      puts: [{ table: 'list_items', id: carrot.id, patch: { packs: [{ grams: 1000, count: 3 }] } }],
    });
    await other(port, { opId: newId(), kind: 'saveItems', add: [], remove: [soap.id] });
    expect(boxes()).toEqual(before);
    await user.click(screen.getByRole('button', { name: '3 changes · Show' }));
    expect(box(/Kerzen/)).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Seife/ })).toBeNull();
    expect(box(/Möhren/).closest('label')!.textContent).toContain('3\u00a0× 1\u00a0kg');
    expect(screen.queryByRole('button', { name: /Show/ })).toBeNull();
  });

  it('adds and ticks here while the other phone’s changes still wait', async () => {
    const { port, user } = open();
    await other(port, { opId: newId(), kind: 'saveItems', add: [typed('Kerzen')], remove: [] });
    await user.click(screen.getByRole('button', { name: '+ Add' }));
    await user.type(screen.getByRole('textbox'), 'Batterien{Enter}');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(box(/Möhren/));
    await settled();
    await user.click(trolleyButton());
    expect(box(/Batterien/)).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Kerzen/ })).toBeNull();
    expect(screen.getByRole('button', { name: '1 change · Show' })).toBeTruthy();
    expect(within(trolley()!).getByRole('checkbox', { name: /Möhren/ })).toBeTruthy();
  });

  it('keeps one ticked row when both tick the same one', async () => {
    const { port, user } = open();
    const id = rowOf(port, 'carrot').id;
    await user.click(box(/Möhren/));
    await tickRemotely(port, id);
    await settled();
    await user.click(trolleyButton());
    expect(screen.getAllByRole('checkbox', { name: /Möhren/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Done shopping (1)' })).toBeTruthy();
    expect(within(trolley()!).getByRole('checkbox', { name: /Möhren/ })).toBeTruthy();
  });
});

describe('the stock-up list', () => {
  it('is a second segment, and "Add to this trip" puts an item on this trip once', async () => {
    const { port, user } = open();
    const barberries = () => screen.queryAllByRole('checkbox', { name: /Berberitzen/ }).length;
    // The week needs some as well: that row stands on its own.
    const before = barberries();
    await user.click(screen.getByRole('radio', { name: 'Stock-up (1)' }));
    const row = port.getSnapshot().list.find((r) => r.list === 'stockUp')!;
    await user.click(screen.getByRole('button', { name: 'Add to this trip' }));
    expect(port.changes.at(-1)).toMatchObject({ kind: 'addToTrip', itemId: row.id });
    expect(screen.queryByRole('radio', { name: /Stock-up/ })).toBeNull();
    expect(barberries()).toBe(before + 1);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('radio', { name: 'Stock-up (1)' })).toBeTruthy();
    expect(barberries()).toBe(1);
  });
});
