// @vitest-environment jsdom
// The everyday way: ticking, adding, amounts, "Done shopping", and both phones at once.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListItem } from '../../domain/types.ts';
import { rowId } from '../../sync/ids.ts';
import { createFakePort, FAKE_TODAY, type FakePort, type Scenario } from '../fake/index.tsx';
import { boughtActions } from '../model/inventory.ts';
import { hideBar } from '../base/index.ts';
import { newId, PortProvider } from '../port.ts';
import { GUARD_MS } from './guard.ts';
import { hold } from './held.ts';
import { ListScreen } from './ListScreen.tsx';
// The port derives the list after each change, as in the app.
import './routes.tsx';

afterEach(() => {
  cleanup();
  hideBar();
});

const clock = performance.now.bind(performance);
let skew = 0;
/** Long enough since the last thing came up for a tap to count. */
const later = () => (skew += GUARD_MS + 1);

const page = (port: FakePort) =>
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <MemoryRouter>
        <ListScreen />
      </MemoryRouter>
    </PortProvider>,
  );

function open(scenario: Scenario = 'week') {
  vi.spyOn(performance, 'now').mockImplementation(() => clock() + skew);
  const port = createFakePort(scenario);
  const view = page(port);
  // As a person would: a moment after what was done before.
  const real = userEvent.setup();
  const user = {
    ...real,
    click: (on: Element) => (later(), real.click(on)),
    keyboard: (keys: string) => (later(), real.keyboard(keys)),
  };
  return { port, user, hasty: real, view };
}

const rowOf = (port: FakePort, ingredientId: string): ListItem =>
  port.getSnapshot().list.find((r) => r.ingredientId === ingredientId)!;
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const boxes = () => screen.queryAllByRole('checkbox').map((b) => b.closest('label')!.textContent);
const trolley = () => screen.queryByRole('list', { name: /In the trolley/ });
const finishedRows = (port: FakePort) => port.getSnapshot().list.filter((r) => r.finished);
const lotsOf = (port: FakePort, ingredientId: string) =>
  port.getSnapshot().stock.filter((s) => s.ingredientId === ingredientId);
/** A store that takes its time: nothing is stored until `release`. */
function slow(port: FakePort) {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const real = port.dispatch.bind(port);
  const spy = vi.spyOn(port, 'dispatch').mockImplementation(async (change) => {
    await gate;
    await real(change);
  });
  return { spy, release: () => act(async () => open()) };
}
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
  it('warns about a pot that somebody must not eat, behind “Show” like other news', async () => {
    const name = 'These dishes no longer fit';
    const { port, user } = open();
    await other(port, { opId: 'g', kind: 'setLabel', personId: 'person-a', label: 'gluten', on: true });
    expect(screen.queryByRole('list', { name })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Show/ }));
    expect(within(screen.getByRole('list', { name })).getAllByRole('link').length).toBeGreaterThan(0);
  });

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

  it('keeps ticked rows where they are, however long it takes', async () => {
    const { user } = open();
    const before = names();
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
    await user.click(box(/Möhren/));
    await user.click(box(/Eier/));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    vi.useRealTimers();
    expect(names()).toEqual(before);
    expect([box(/Möhren/).checked, box(/Eier/).checked]).toEqual([true, true]);
    expect(screen.queryByRole('button', { name: /In the trolley/ })).toBeNull();
    // A second tap takes it back, in the same place.
    await user.click(box(/Möhren/));
    expect(names()).toEqual(before);
    expect(box(/Möhren/).checked).toBe(false);
  });

  it('has them in the closed trolley once the page was left', async () => {
    const { port, user, view } = open();
    const rows = boxes().length;
    await user.click(box(/Möhren/));
    await user.click(box(/Eier/));
    view.unmount();
    page(port);
    expect(boxes()).toHaveLength(rows - 2);
    expect(trolleyButton().textContent).toContain('In the trolley (2)');
    expect(trolleyButton().getAttribute('aria-expanded')).toBe('false');
    await user.click(trolleyButton());
    expect(within(trolley()!).getAllByRole('checkbox')).toHaveLength(2);
    // Unticked there, it stays there until the page is left again.
    await user.click(box(/Möhren/));
    expect(within(trolley()!).getByRole('checkbox', { name: /Möhren/ })).toHaveProperty('checked', false);
    expect(trolleyButton().textContent).toContain('In the trolley (1)');
    expect(boxes()).toHaveLength(rows);
  });

  it('says only what is stored', async () => {
    const { port, user } = open();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = vi.spyOn(port, 'dispatch').mockRejectedValue(new Error('full'));
    await user.click(box(/Möhren/));
    expect(await screen.findByText('Not saved. Please try again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(box(/Möhren/).checked).toBe(false);
    // What was typed is not lost.
    await user.click(screen.getByRole('button', { name: '+ Add' }));
    await user.type(screen.getByRole('textbox'), 'Kerzen{Enter}');
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('Kerzen');
    expect(screen.queryByText(/added/)).toBeNull();
    failing.mockRestore();
    quiet.mockRestore();
    await user.type(screen.getByRole('textbox'), '{Enter}');
    expect(await screen.findByText(/Kerzen.* added\./)).toBeTruthy();
  });

  it('says it only once it is stored', async () => {
    const { port, user } = open();
    const store = slow(port);
    await user.click(box(/Möhren/));
    await user.click(box(/Möhren/));
    expect(box(/Möhren/).checked).toBe(false);
    // The second tap on a row that is being stored does nothing.
    expect(store.spy).toHaveBeenCalledTimes(1);
    await store.release();
    expect(box(/Möhren/).checked).toBe(true);
  });

  it('puts away once on a double tap, and one Undo brings it back', async () => {
    const { port, user } = open('twoShops');
    await user.click(box(/Möhren/));
    const eggs = lotsOf(port, 'carrot').length;
    const store = slow(port);
    const done = screen.getByRole('button', { name: 'Done shopping (1)' });
    await user.click(done);
    await user.click(done);
    expect(store.spy).toHaveBeenCalledTimes(1);
    await store.release();
    await screen.findByText('1 thing put away.');
    expect(finishedRows(port).map((r) => r.finished!.trip)).toEqual([1]);
    expect(lotsOf(port, 'carrot').length).toBe(eggs + 1);
    store.spy.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(finishedRows(port)).toEqual([]);
    expect(lotsOf(port, 'carrot').length).toBe(eggs);
  });

  it('puts a row away once, also if the other phone’s “Done shopping” came first', async () => {
    const { port, user } = open('twoShops');
    await user.click(box(/Möhren/));
    const row = rowOf(port, 'carrot');
    const lots = lotsOf(port, 'carrot').length;
    const finish = () => ({
      opId: newId(),
      kind: 'finishShopping' as const,
      items: [{ id: row.id, chain: row.chain }],
      on: FAKE_TODAY,
      actions: boughtActions([rowOf(port, 'carrot')], port.getSnapshot().ingredients, FAKE_TODAY),
    });
    const mine = finish();
    await other(port, finish());
    await act(() => port.dispatch(mine));
    expect(finishedRows(port).map((r) => r.finished!.trip)).toEqual([1]);
    expect(lotsOf(port, 'carrot').length).toBe(lots + 1);
  });

  it('numbers the second trip to a shop 2', async () => {
    const { port, user } = open('twoShops');
    const chain = rowOf(port, 'carrot').chain;
    const sameShop = port.getSnapshot().list.find((r) => r.chain === chain && r.ingredientId !== 'carrot')!;
    const name = port.getSnapshot().ingredients.get(sameShop.ingredientId!)!.name.de;
    for (const next of [/Möhren/, new RegExp(name)]) {
      await user.click(screen.getAllByRole('checkbox', { name: next })[0]!);
      await user.click(screen.getByRole('button', { name: 'Done shopping (1)' }));
      await screen.findByText('1 thing put away.');
    }
    expect(
      finishedRows(port)
        .map((r) => [r.chain, r.finished!.trip])
        .sort(),
    ).toEqual([
      [chain, 1],
      [chain, 2],
    ]);
  });

  it('gives the keyboard the button beside “Done shopping” afterwards', async () => {
    const { user } = open('twoShops');
    await user.click(box(/Möhren/));
    screen.getByRole('button', { name: 'Done shopping (1)' }).focus();
    await user.keyboard('{Enter}');
    await screen.findByText('1 thing put away.');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add' }));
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

  it('ticks with one tap and takes it back with the next, without a bar', async () => {
    const { port, user } = open();
    const row = rowOf(port, 'carrot');
    await user.click(box(/Möhren/));
    expect(port.changes.at(-1)).toMatchObject({ kind: 'checkItem', itemId: row.id, packs: row.packs });
    expect(box(/Möhren/).checked).toBe(true);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    await user.click(box(/Möhren/));
    expect(port.changes.at(-1)).toMatchObject({ kind: 'checkItem', itemId: row.id, packs: null });
    expect(box(/Möhren/).checked).toBe(false);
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
    expect(await screen.findByText(/Eier.*: amount changed\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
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
    expect(
      screen.getAllByRole('checkbox', { name: /Eier/ }).map((b) => (b as HTMLInputElement).checked),
    ).toEqual([true, false]);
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
    // Undo: back where they were, ticked.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(boxes()).toHaveLength(rows);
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
  it('brings a row the other phone took out of the trolley back only on “Show”', async () => {
    const { port, user, view } = open();
    await user.click(box(/Möhren/));
    await user.click(box(/Eier/));
    view.unmount();
    page(port);
    const before = names();
    const row = rowOf(port, 'carrot');
    await other(port, { opId: newId(), kind: 'checkItem', itemId: row.id, packs: null });
    expect(names()).toEqual(before);
    expect(trolleyButton().textContent).toContain('(1)');
    await user.click(screen.getByRole('button', { name: '1 change · Show' }));
    expect(box(/Möhren/).checked).toBe(false);
    expect(screen.queryByRole('button', { name: /· Show/ })).toBeNull();
  });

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
    // "Show" adds the rest row; the ticked one stays where it is.
    await user.click(screen.getByRole('button', { name: '1 change · Show' }));
    expect(screen.getAllByRole('checkbox', { name: /Eier/ })).toHaveLength(2);
    expect(trolley()).toBeNull();
  });

  // The server keeps packs as JSON and hands them back with "count" before "grams".
  it('takes a row as unchanged that comes back with its packs written the other way round', () => {
    const { port } = open();
    const row = rowOf(port, 'carrot');
    const back = { ...row, packs: row.packs.map(({ grams, count }) => ({ count, grams })) };
    expect(hold(new Map(), [row], [back]).size).toBe(0);
    const more = { ...row, packs: row.packs.map(({ grams, count }) => ({ count: count + 1, grams })) };
    expect(hold(new Map(), [row], [more]).size).toBe(1);
  });

  it('holds everything else back until "Show"', async () => {
    const { port, user } = open();
    await act(() => port.dispatch({ opId: 'a', kind: 'saveItems', add: [typed('Seife')], remove: [] }));
    const soap = port.getSnapshot().list.find((r) => r.text === 'Seife')!;
    // This phone's own change is over before the other's arrives.
    await act(() => new Promise((resolve) => setTimeout(resolve)));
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

  it('shows at once what arrives on a list that shows no row, and holds back from then on', async () => {
    const { port } = open();
    // Everything is bought here: the page is open, and empty.
    const { list, ingredients } = port.getSnapshot();
    const ticked = list.map((r) => ({ ...r, checked: true }));
    await act(() =>
      port.dispatch({
        opId: newId(),
        kind: 'finishShopping',
        items: list.map((r) => ({ id: r.id, chain: null })),
        on: FAKE_TODAY,
        actions: boughtActions(ticked, ingredients, FAKE_TODAY),
      }),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(boxes()).toEqual([]);
    const add = [typed('Kerzen'), typed('Seife')];
    await other(port, { opId: newId(), kind: 'saveItems', add, remove: [] });
    expect(box(/Kerzen/)).toBeTruthy();
    expect(box(/Seife/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Show/ })).toBeNull();
    await other(port, { opId: newId(), kind: 'saveItems', add: [typed('Salz')], remove: [] });
    expect(screen.queryByRole('checkbox', { name: /Salz/ })).toBeNull();
    screen.getByRole('button', { name: '1 change · Show' });
  });

  it('adds and ticks here while the other phone’s changes still wait', async () => {
    const { port, user } = open();
    await other(port, { opId: newId(), kind: 'saveItems', add: [typed('Kerzen')], remove: [] });
    await user.click(screen.getByRole('button', { name: '+ Add' }));
    await user.type(screen.getByRole('textbox'), 'Batterien{Enter}');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(box(/Möhren/));
    expect(box(/Batterien/)).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Kerzen/ })).toBeNull();
    // The bar of the own entry has the place first.
    act(() => hideBar());
    expect(screen.getByRole('button', { name: '1 change · Show' })).toBeTruthy();
    expect(box(/Möhren/).checked).toBe(true);
  });

  it('inserts nothing of the other phone’s changes through an own tick', async () => {
    const { port, user } = open();
    const plan = port.getSnapshot().plans[0]!;
    const before = names();
    const asked = rowOf(port, 'egg').neededGrams!;
    // Twice as much of every dish: more eggs are needed.
    await other(port, {
      opId: newId(),
      kind: 'rows',
      puts: plan.batches.map((b) => ({ table: 'batches', id: b.id, patch: { scale: b.scale * 2 } })),
    });
    expect(rowOf(port, 'egg').neededGrams!).toBeGreaterThan(asked);
    await user.click(box(/Eier/));
    expect(box(/Eier/).checked).toBe(true);
    expect(names()).toEqual(before);
    await user.click(screen.getByRole('button', { name: /· Show$/ }));
    expect(screen.getAllByRole('checkbox', { name: /Eier/ })).toHaveLength(2);
  });

  it('keeps one ticked row when both tick the same one', async () => {
    const { port, user } = open();
    const id = rowOf(port, 'carrot').id;
    await user.click(box(/Möhren/));
    await tickRemotely(port, id);
    expect(screen.getAllByRole('checkbox', { name: /Möhren/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Done shopping (1)' })).toBeTruthy();
    expect(box(/Möhren/).checked).toBe(true);
  });
});

describe('mis-taps', () => {
  const sheet = () => screen.queryByRole('dialog');

  it('loses the second of a double tap on “Done shopping”: no shop is chosen', async () => {
    const { port, user, hasty } = open();
    await user.click(box(/Möhren/));
    later();
    const done = screen.getByRole('button', { name: 'Done shopping (1)' });
    await hasty.click(done);
    await hasty.click(screen.getByRole('button', { name: 'Aldi' }));
    await hasty.click(sheet()!);
    expect(sheet()).toBeTruthy();
    expect(finishedRows(port)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Aldi' }));
    expect(finishedRows(port)).toHaveLength(1);
    // The bar has just come up.
    await hasty.click(screen.getByRole('button', { name: 'Undo' }));
    expect(finishedRows(port)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(finishedRows(port)).toEqual([]);
  });

  it('loses a tap only where the bar stood, just after it has gone', async () => {
    // Where the bar stands, as a phone would lay it out.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const isBar = this.getAttribute('role') === 'status' && !!this.querySelector(':scope > div > p');
      return { top: isBar ? 500 : 0, bottom: isBar ? 560 : 0 } as DOMRect;
    });
    const { user } = open();
    const add = async (what: string) => {
      await user.click(screen.getByRole('button', { name: '+ Add' }));
      await user.type(screen.getByRole('textbox'), `${what}{Enter}`);
      await user.click(screen.getByRole('button', { name: 'Close' }));
    };
    await add('Kerzen');
    later();
    act(() => hideBar());
    // A row that has long stood elsewhere takes the tap at once.
    fireEvent.click(box(/Möhren/), { clientY: 100, detail: 1 });
    expect(box(/Möhren/).checked).toBe(true);
    await add('Seife');
    later();
    act(() => hideBar());
    fireEvent.click(box(/Eier/), { clientY: 530, detail: 1 });
    expect(box(/Eier/).checked).toBe(false);
    later();
    fireEvent.click(box(/Eier/), { clientY: 530, detail: 1 });
    expect(box(/Eier/).checked).toBe(true);
  });

  it('loses it after a sheet closed or the trolley opened', async () => {
    const { port, user, hasty, view } = open();
    later();
    await hasty.click(screen.getByRole('button', { name: /More for .Eier/ }));
    await hasty.click(screen.getByRole('button', { name: 'Close' }));
    expect(sheet()).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Got this' }));
    await hasty.click(box(/Möhren/));
    expect(box(/Möhren/).checked).toBe(false);
    view.unmount();
    page(port);
    later();
    await hasty.click(trolleyButton());
    await hasty.click(box(/Eier/));
    expect(box(/Eier/).checked).toBe(true);
  });
});

describe('mis-taps while changes wait', () => {
  it('keeps the stock-up row the other phone takes along', async () => {
    const { port, user } = open();
    await user.click(screen.getByRole('radio', { name: 'Stock-up (1)' }));
    const before = boxes();
    const row = port.getSnapshot().list.find((r) => r.list === 'stockUp')!;
    await other(port, { opId: newId(), kind: 'addToTrip', itemId: row.id });
    expect(boxes()).toEqual(before);
    await user.click(screen.getByRole('button', { name: /· Show$/ }));
    expect(screen.queryByRole('radio', { name: /Stock-up/ })).toBeNull();
  });
});

describe('the trolley', () => {
  /** Carrots and eggs ticked, the page left and opened again, the trolley open. */
  async function filled() {
    const start = open();
    await start.user.click(box(/Möhren/));
    await start.user.click(box(/Eier/));
    start.view.unmount();
    page(start.port);
    await start.user.click(trolleyButton());
    return start;
  }

  it('puts what was unticked there back in its place when it is closed', async () => {
    const { user } = await filled();
    await user.click(box(/Möhren/));
    expect(within(trolley()!).getByRole('checkbox', { name: /Möhren/ })).toBeTruthy();
    await user.click(trolleyButton());
    expect(box(/Möhren/).checked).toBe(false);
    expect(screen.queryByRole('checkbox', { name: /Eier/ })).toBeNull();
    expect(trolleyButton().textContent).toContain('(1)');
  });

  it('never says everything is in it while something is open', async () => {
    const { port, user } = await filled();
    for (const row of port.getSnapshot().list.filter((r) => !r.checked)) {
      await act(() => port.dispatch({ opId: newId(), kind: 'checkItem', itemId: row.id, packs: row.packs }));
    }
    cleanup();
    page(port);
    expect(screen.getByText('Everything is in the trolley.')).toBeTruthy();
    await user.click(trolleyButton());
    await user.click(box(/Möhren/));
    expect(screen.queryByText('Everything is in the trolley.')).toBeNull();
    expect(screen.getByText('1 still open.')).toBeTruthy();
    await user.click(trolleyButton());
    expect(box(/Möhren/).checked).toBe(false);
    // And what the other phone takes out again waits, but is counted.
    await other(port, { opId: newId(), kind: 'checkItem', itemId: rowOf(port, 'egg').id, packs: null });
    expect(screen.getByRole('button', { name: '1 change · Show' })).toBeTruthy();
    expect(screen.queryByText('Everything is in the trolley.')).toBeNull();
    await user.click(screen.getByRole('button', { name: '1 change · Show' }));
    expect(box(/Eier/).checked).toBe(false);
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
