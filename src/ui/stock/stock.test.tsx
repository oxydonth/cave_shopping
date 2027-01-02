// The Stock tab and "What is at home?", on the real port and, where the other phone speaks,
// on the made-up one.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { ingredients } from '../../data/ingredients/index.ts';
import type { DateStr, Lot, Move, StockAction, StockItem, Write } from '../../domain/types.ts';
import { hideBar } from '../base/index.ts';
import * as invented from '../fake/data.ts';
// As in the app: after every change the list is worked out again, and written.
import '../list/routes.tsx';
import { createFakePort, FAKE_TODAY } from '../fake/index.tsx';
import { openStore, setupOf } from '../fake/scenarios.ts';
import { stockItems, toWrites } from '../model/inventory.ts';
import { addDays } from '../model/logic.ts';
import { PortProvider, type AppPort } from '../port.ts';
import { createRealPort } from '../real/port.ts';
import { freezeLines } from './freezing.ts';
import { firstToEnd, onlyTaste } from './rows.ts';
import stockSlot from './slot.tsx';

const TODAY: DateStr = '2027-01-06';
let ops = 0;
const op = () => `stock-${++ops}`;

afterEach(() => {
  cleanup();
  hideBar();
});

/** A household that has bought nothing yet. */
function household(): AppPort {
  let ticks = 0;
  const now = () => Date.parse(`${TODAY}T12:00:00Z`) + ticks++;
  return createRealPort(openStore(setupOf('real', TODAY), TODAY, now), { today: () => TODAY });
}

function show(port: AppPort, path = '/stock', today = TODAY, state?: object) {
  const router = createMemoryRouter(
    [...stockSlot.routes, { path: '/start', element: <h1>first start</h1> }],
    { initialEntries: [state ? { pathname: path, state } : path] },
  );
  render(
    <PortProvider port={port} today={today}>
      <RouterProvider router={router} />
    </PortProvider>,
  );
  return { user: userEvent.setup(), router };
}

/** Without the marks that keep a filled-in word's direction. */
const text = (node: Element | null = document.body) => node!.textContent!.replace(/[\u2066-\u2069]/g, '');
const rows = () => [...document.querySelectorAll('li')].map((li) => text(li));
const sheet = () => within(screen.getByRole('dialog'));
const stock = (port: AppPort) => port.getSnapshot().stock;
const of = (port: AppPort, ingredientId: string) =>
  stock(port).filter((item) => item.ingredientId === ingredientId);
const total = (items: StockItem[]) => items.reduce((sum, item) => sum + item.grams, 0);

const enter = (ingredientId: string, grams: number, more: Partial<StockAction> = {}): StockAction =>
  ({
    ...{ do: 'enter', ingredientId, grams, packGrams: grams, rough: false, opened: false },
    ...{ place: 'fridge', origin: 'bought' },
    ...more,
  }) as StockAction;

async function store(port: AppPort, ...actions: StockAction[]): Promise<void> {
  const s = port.getSnapshot();
  const opId = op();
  const puts = toWrites(actions, s.lots, s.moves, s.ingredients, opId, TODAY);
  if ('refused' in puts) throw new Error(puts.refused);
  await port.dispatch({ opId, kind: 'rows', puts });
}

/** Types into the search field and takes the first food found. */
async function choose(user: ReturnType<typeof userEvent.setup>, word: string): Promise<void> {
  const search = screen.getByRole('searchbox');
  await user.clear(search);
  await user.type(search, word);
  await user.click(within(screen.getByRole('list', { name: 'Foods found' })).getAllByRole('button')[0]!);
}

describe('an empty stock', () => {
  it('says what to do', async () => {
    const { user, router } = show(household());
    expect(text()).toContain('What is in your fridge, freezer and cupboard? Enter it here.');
    await user.click(screen.getByRole('link', { name: 'Enter food' }));
    expect(router.state.location.pathname).toBe('/stock/enter/all');
  });
});

describe('entering food', () => {
  it('takes one thing after the other, found in German or English', async () => {
    const port = household();
    const { user, router } = show(port, '/stock/enter/all', TODAY, { from: 'start' });
    screen.getByRole('heading', { name: 'What is at home?' });
    // Produce can also be counted in pieces.
    await choose(user, 'Möhre');
    await user.click(screen.getByRole('radio', { name: 'Pieces' }));
    const pieces = screen.getByLabelText('How many pieces');
    await user.clear(pieces);
    await user.type(pieces, '5');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const carrot = ingredients.get('carrot')!;
    expect(total(of(port, 'carrot'))).toBeCloseTo(5 * carrot.gramsPerPiece!, 3);
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
    // Two packs are two, each with a date and a state of its own.
    await choose(user, 'passata');
    const packs = screen.getByLabelText(/^Packs of|^How many packs/);
    await user.clear(packs);
    await user.type(packs, '2');
    await user.click(screen.getByRole('checkbox', { name: 'Opened' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(
      of(port, 'passata')
        .map((item) => item.opened)
        .sort(),
    ).toEqual([false, true]);
    // By weight, in the place that was chosen.
    await choose(user, 'Reis');
    await user.click(screen.getByRole('radio', { name: 'Grams' }));
    await user.type(screen.getByLabelText('How many grams'), '300');
    await user.click(screen.getByRole('radio', { name: 'freezer' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(stock(port).find((item) => item.grams === 300)!.place).toBe('freezer');
    // All of it is listed, and "Undo" takes the last one away again.
    expect(rows()).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(rows()).toHaveLength(3);
    // "Done" leads back to where it was asked.
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(router.state.location.pathname).toBe('/start');
  });

  it('takes raw meat only with the date on the pack, and never says that it is good', async () => {
    const port = household();
    const { user } = show(port, '/stock/enter/all');
    await choose(user, 'minced beef');
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'cupboard' })).toBeNull();
    // Enter in the amount stores nothing either.
    await user.type(screen.getByLabelText(/^Packs of|^How many packs/), '{Enter}');
    expect(stock(port)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }));
    expect(of(port, 'beef-mince')[0]!.useBy).toBe(addDays(TODAY, 1));
    expect(text()).toContain('until tomorrow, as on the pack');
    // The date is said back in words, and one tap takes it all back.
    expect(text()).toMatch(/Added: Beef mince.* · until Thursday, 7 January 2027, as on the pack/);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(stock(port)).toEqual([]);
    await choose(user, 'minced beef');
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }));
    // A day that has passed is asked back.
    await choose(user, 'minced beef');
    await user.type(screen.getByLabelText('Date on the pack'), '2027-01-04');
    await user.click(screen.getByRole('button', { name: 'Add with this date' }));
    expect(text()).toMatch(/That day has passed\. Does the pack really say/);
    expect(of(port, 'beef-mince')).toHaveLength(1);
    expect(text()).not.toMatch(/safe(?!ty advice)/i);
  });

  it('says in the bar the date the row says, also where it is shorter than the pack', async () => {
    const port = household();
    const { user } = show(port, '/stock/enter/all');
    await choose(user, 'minced beef');
    await user.click(screen.getByRole('checkbox', { name: 'Opened' }));
    await user.type(screen.getByLabelText('Date on the pack'), addDays(TODAY, 5));
    await user.click(screen.getByRole('button', { name: 'Add with this date' }));
    // Opened mince keeps one day, whatever the pack says.
    expect(of(port, 'beef-mince')[0]!.useBy).toBe(addDays(TODAY, 1));
    expect(rows()[0]).toContain('about until tomorrow, our estimate');
    expect(text()).toContain('· about until Thursday, 7 January 2027, our estimate');
    expect(text()).not.toContain('11 January');
  });

  it('does not forget a food that was chosen and not added without saying so', async () => {
    const port = household();
    const { user, router } = show(port, '/stock/enter/all');
    await choose(user, 'minced beef');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(router.state.location.pathname).toBe('/stock/enter/all');
    expect(text(screen.getByRole('dialog'))).toMatch(/Beef mince.* has not been added yet/);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    screen.getByRole('button', { name: 'Tomorrow' });
    // "Back" asks as well.
    await user.click(screen.getByRole('link', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Leave without it' }));
    expect(router.state.location.pathname).toBe('/stock');
    expect(stock(port)).toEqual([]);
  });

  it('offers the cupboard to nothing that has to be kept cold', async () => {
    const { user } = show(household(), '/stock/enter/all');
    const cupboard = () => screen.queryByRole('radio', { name: 'cupboard' });
    for (const word of ['minced beef', 'Speck', 'milk', 'Frozen']) {
      await choose(user, word);
      expect(cupboard(), word).toBeNull();
    }
    // A closed jar may stand there, an opened one not.
    await choose(user, 'passata');
    await user.click(screen.getByRole('radio', { name: 'cupboard' }));
    await user.click(screen.getByRole('checkbox', { name: 'Opened' }));
    expect(cupboard()).toBeNull();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'fridge' }).checked).toBe(true);
    await choose(user, 'Möhre');
    expect(cupboard()).not.toBeNull();
  });

  it('asks of meat from the freezer how long it has been there', async () => {
    const port = household();
    const { user } = show(port, '/stock/enter/freezer');
    await choose(user, 'minced beef');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'freezer' }).checked).toBe(true);
    await user.click(screen.getByRole('button', { name: 'This month' }));
    const keeps = ingredients.get('beef-mince')!.keepsDays.frozen!;
    expect(of(port, 'beef-mince')[0]).toMatchObject({ place: 'freezer', useBy: addDays(TODAY, keeps) });
    expect(text()).toContain('our estimate');
    // Taken out on the day it was entered, it counts as thawed all the same.
    await store(port, { do: 'move', lotId: of(port, 'beef-mince')[0]!.id, place: 'fridge' });
    const [out] = of(port, 'beef-mince');
    expect(out).toMatchObject({ thawed: true, place: 'fridge' });
    expect(out!.useBy! <= addDays(TODAY, 2)).toBe(true);
  });

  it('counts frozen food that is not in the freezer as thawed, and asks it no date', async () => {
    const port = household();
    const { user } = show(port, '/stock/enter/all');
    for (const word of ['saithe', 'prawns', 'Frozen peas']) {
      await choose(user, word);
      await user.click(screen.getByRole('radio', { name: 'fridge' }));
      expect(text()).toContain('counts as thawed');
      expect(screen.queryByLabelText('Date on the pack')).toBeNull();
      expect(screen.queryByRole('button', { name: /^Add with|^Tomorrow$/ })).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Add' }));
    }
    expect(stock(port)).toHaveLength(3);
    for (const item of stock(port))
      expect(item).toMatchObject({ place: 'fridge', thawed: true, useBy: addDays(TODAY, 2) });
    // In the freezer the date on the pack still counts for raw fish.
    await choose(user, 'saithe');
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    screen.getByLabelText('Date on the pack');
  });

  it('forgets the date of frozen goods that go from the freezer into the fridge', async () => {
    const port = household();
    const far = addDays(TODAY, 200);
    // Entered here today, bought earlier with a date, and found after its date.
    await store(port, enter('prawns-frozen', 250, { place: 'freezer', origin: 'entry', useBy: far }));
    await store(
      port,
      enter('saithe-frozen', 250, { place: 'freezer', useBy: far, gotOn: addDays(TODAY, -9) }),
    );
    const past = addDays(TODAY, -3);
    await store(port, enter('peas-frozen', 450, { place: 'freezer', origin: 'entry', useBy: past }));
    for (const { id } of stock(port)) await store(port, { do: 'move', lotId: id, place: 'fridge' });
    for (const item of stock(port))
      expect(item).toMatchObject({ place: 'fridge', thawed: true, useBy: addDays(TODAY, 2) });
    show(port);
    expect(text()).not.toMatch(/as on the pack|Throw it away/);
  });

  it('never says to throw away what has just been called some months old', async () => {
    const port = household();
    const { user } = show(port, '/stock/enter/freezer');
    for (const word of ['minced beef', 'Kassler', 'salmon', 'trout']) {
      await choose(user, word);
      await user.click(screen.getByRole('button', { name: '1 to 3 months ago' }));
    }
    expect(stock(port)).toHaveLength(4);
    for (const item of stock(port)) {
      const { frozen } = ingredients.get(item.ingredientId)!.keepsDays;
      expect(item.useBy, item.ingredientId).toBe(addDays(TODAY, frozen! - 30));
    }
    expect(text()).not.toContain('Throw it away');
    cleanup();
    // The same for raw goods that were bought frozen, past the date on their pack.
    const past = addDays(TODAY, -3);
    await store(port, enter('prawns-frozen', 250, { place: 'freezer', useBy: past }));
    const later = freezeLines(port.getSnapshot(), addDays(TODAY, 200));
    expect(later.filter((line) => line.kind === 'past')).toEqual([]);
    // Also long after: in the freezer it has lost taste, and nothing is hidden or thrown away.
    show(port, '/stock', addDays(TODAY, 200));
    expect(text()).not.toContain('Throw it away');
    expect(rows().filter((row) => row.includes('It may have lost taste: use it soon.'))).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: /Beef mince/ }));
    sheet().getByRole('button', { name: 'Used up' });
    sheet().getByRole('button', { name: 'Into the fridge' });
    sheet().getByLabelText(/^How many/);
  });

  it('guesses for what has no date, and says so', async () => {
    const port = household();
    const { user } = show(port, '/stock/enter/all');
    await choose(user, 'milk');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const [milk] = stock(port);
    const { closed } = ingredients.get(milk!.ingredientId)!.keepsDays;
    expect(milk!.useBy).toBe(closed >= 180 ? null : addDays(TODAY, Math.ceil(closed / 2)));
    // What keeps half a year and more gets no date at all.
    await choose(user, 'Reis');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(stock(port).find((item) => item.ingredientId !== milk!.ingredientId)!.useBy).toBeNull();
  });
});

describe('what is at home', () => {
  it('stands by place, with what has to be used first on top', async () => {
    const port = household();
    await store(
      port,
      enter('milk-3-5', 1030),
      enter('beef-mince', 400),
      enter('chickpeas-can', 240, { place: 'cupboard' }),
      enter('peas-frozen', 450, { place: 'freezer' }),
    );
    show(port);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => text(h));
    expect(headings).toEqual(['Use soon', 'Fridge', 'Freezer', 'Cupboard']);
    expect(rows()[0]).toMatch(/Beef mince.*about until tomorrow, our estimate · fridge.*400\s?g/s);
    expect(rows()).toHaveLength(stock(port).length);
  });

  it('shows what every finished shopping put away', async () => {
    const port = household();
    const puts = [...ingredients.values()].slice(0, 40).map((one) => enter(one.id, 100, { ref: one.id }));
    await store(port, ...puts);
    show(port);
    expect(rows()).toHaveLength(40);
  });
});

describe('a tap on a thing', () => {
  /** The sheet of the only row of this food. */
  async function tapped(ingredientId: string, grams: number, more: Partial<StockAction> = {}) {
    const port = household();
    await store(port, enter(ingredientId, grams, more));
    const { user } = show(port);
    const row = () =>
      screen.getByRole('button', { name: new RegExp(ingredients.get(ingredientId)!.name.en) });
    await user.click(row());
    const before = stock(port);
    const tap = (name: string) => user.click(sheet().getByRole('button', { name }));
    const undo = async () => {
      await user.click(screen.getByRole('button', { name: 'Undo' }));
      expect(stock(port)).toEqual(before);
    };
    return { port, user, tap, undo, row };
  }

  it('puts the amount right', async () => {
    const { port, user, tap, undo } = await tapped('passata', 500);
    const field = sheet().getByLabelText('How many grams are left?');
    await user.clear(field);
    await user.type(field, '200');
    await tap('Save amount');
    expect(total(stock(port))).toBe(200);
    expect(screen.queryByRole('dialog')).toBeNull();
    await undo();
  });

  it('writes nothing when the amount is saved as it was shown', async () => {
    // 15 g of a lemon is less than a quarter of one: asked in grams, and not rounded away.
    for (const [ingredientId, grams] of [
      ['lemon', 15],
      ['passata', 333.3],
      ['carrot', 101],
    ] as const) {
      const { port, user, tap } = await tapped(ingredientId, grams);
      const moves = port.getSnapshot().moves.length;
      if (ingredientId === 'lemon')
        expect(sheet().getByLabelText<HTMLInputElement>('How many grams are left?').value).toBe('15');
      await tap('Save amount');
      expect(screen.queryByRole('dialog'), ingredientId).toBeNull();
      expect(port.getSnapshot().moves, ingredientId).toHaveLength(moves);
      expect(total(stock(port))).toBe(grams);
      // Typed and typed back is no change either.
      await user.click(
        screen.getByRole('button', { name: new RegExp(ingredients.get(ingredientId)!.name.en) }),
      );
      const field = sheet().getByLabelText<HTMLInputElement>(/^How many/);
      const was = field.value;
      await user.clear(field);
      await user.type(field, was);
      await tap('Save amount');
      expect(port.getSnapshot().moves, ingredientId).toHaveLength(moves);
      cleanup();
    }
  });

  it.each(['Used up', 'Threw away'])('takes it away with "%s", and Undo brings it back', async (name) => {
    const { port, tap, undo } = await tapped('passata', 500);
    await tap(name);
    expect(stock(port)).toEqual([]);
    expect(port.getSnapshot().moves.map((m) => m.kind)).toContain(name === 'Used up' ? 'count' : 'waste');
    await undo();
  });

  it('opens a pack, and an opened can goes into the fridge', async () => {
    const chickpeas = ingredients.get('chickpeas-can')!;
    const { port, tap, undo } = await tapped('chickpeas-can', 240, { place: 'cupboard' });
    await tap('Opened');
    const cold = chickpeas.keepsDays.opened <= 30;
    expect(stock(port)[0]).toMatchObject({ opened: true, place: cold ? 'fridge' : 'cupboard' });
    await undo();
  });

  it('freezes it and takes it out again, as the freezer card does', async () => {
    const { port, user, tap, row } = await tapped('beef-mince', 400);
    await tap('Freeze');
    expect(stock(port)[0]).toMatchObject({ place: 'freezer' });
    expect(port.getSnapshot().moves.some((m) => m.ref.startsWith('frozen|'))).toBe(true);
    await user.click(row());
    await tap('Into the fridge');
    expect(stock(port)[0]).toMatchObject({ place: 'fridge' });
    // Frozen and out on one day: never frozen, so it may go back.
    await user.click(row());
    expect(sheet().queryByRole('button', { name: 'To the cupboard' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close' }));
  });

  it('never freezes what was thawed', async () => {
    const port = household();
    await store(port, enter('beef-mince', 400, { place: 'freezer', gotOn: addDays(TODAY, -10) }));
    await store(port, { do: 'move', lotId: stock(port)[0]!.id, place: 'fridge' });
    const { user } = show(port);
    await user.click(screen.getByRole('button', { name: /Beef mince/ }));
    expect(sheet().queryByRole('button', { name: 'Freeze' })).toBeNull();
    expect(text(screen.getByRole('dialog'))).toContain('do not freeze it again');
  });

  it('takes another date from the pack', async () => {
    const { port, user, tap, undo } = await tapped('beef-mince', 400);
    await tap('Change date');
    await user.type(sheet().getByLabelText('Date on the pack'), addDays(TODAY, 3));
    await tap('Save date');
    expect(stock(port)[0]!.useBy).toBe(addDays(TODAY, 3));
    expect(text()).toContain('Saved: until Saturday, 9 January 2027, as on the pack');
    await undo();
  });

  it('moves it between fridge and cupboard, but not raw meat', async () => {
    const { port, tap, undo } = await tapped('onion', 300, { place: 'cupboard' });
    await tap('To the fridge');
    expect(stock(port)[0]!.place).toBe('fridge');
    await undo();
    cleanup();
    const meat = await tapped('beef-mince', 400);
    expect(sheet().queryByRole('button', { name: 'To the cupboard' })).toBeNull();
    await meat.user.click(screen.getByRole('button', { name: 'Close' }));
  });

  it('offers the cupboard to nothing that was opened or thawed', async () => {
    // Bread may stand there also when opened, thawed not; a closed jar may, an opened one not.
    for (const [ingredientId, more, offered] of [
      ['mixed-rye-bread', {}, true],
      ['mixed-rye-bread', { opened: true }, true],
      ['mixed-rye-bread', { place: 'freezer' }, false],
      ['passata', {}, true],
      ['passata', { opened: true }, false],
    ] as const) {
      const { port, user, row } = await tapped(ingredientId, 500, more);
      if (stock(port)[0]!.place === 'freezer') {
        await user.click(sheet().getByRole('button', { name: 'Into the fridge' }));
        await user.click(row());
      }
      expect(sheet().queryByRole('button', { name: 'To the cupboard' }) !== null).toBe(offered);
      cleanup();
    }
  });

  it('says so where opened or thawed food stands in the cupboard', async () => {
    const port = household();
    await store(port, enter('passata', 500, { opened: true }));
    await store(port, enter('mixed-rye-bread', 750, { place: 'freezer' }));
    // As another phone could have stored it.
    for (const { id } of stock(port)) await store(port, { do: 'move', lotId: id, place: 'cupboard' });
    show(port);
    expect(rows().filter((row) => row.includes('has to be kept cold'))).toHaveLength(2);
  });

  it('counts thawed food past its time as gone, whatever the food is', async () => {
    const port = household();
    // Bread and peas are not raw: only that they were thawed makes their date final.
    await store(port, enter('mixed-rye-bread', 750, { place: 'freezer' }), enter('peas-frozen', 450));
    await store(port, { do: 'move', lotId: of(port, 'mixed-rye-bread')[0]!.id, place: 'fridge' });
    const later = addDays(TODAY, 5);
    const { user } = show(port, '/stock', later);
    expect(rows().filter((row) => row.includes('Throw it away'))).toHaveLength(2);
    expect(
      freezeLines(port.getSnapshot(), later)
        .filter((line) => line.kind === 'past')
        .map((line) => line.ingredientId),
    ).toEqual(['mixed-rye-bread', 'peas-frozen']);
    for (const name of [/bread/i, /peas/i]) {
      await user.click(screen.getByRole('button', { name }));
      expect(sheet().queryByLabelText(/^How many/)).toBeNull();
      for (const gone of ['Used up', 'Freeze', 'Opened', 'To the cupboard'])
        expect(sheet().queryByRole('button', { name: gone })).toBeNull();
      sheet().getByRole('button', { name: 'Threw away' });
      await user.click(screen.getByRole('button', { name: 'Close' }));
    }
  });

  it('says of cold food in the cupboard that it must not stay there', async () => {
    const port = household();
    await store(port, enter('bacon', 200, { place: 'cupboard' }), enter('beef-mince', 400));
    // As another phone could have stored it.
    await store(port, { do: 'move', lotId: of(port, 'beef-mince')[0]!.id, place: 'cupboard' });
    const { user } = show(port);
    expect(screen.queryByRole('heading', { name: 'Cupboard' })).toBeNull();
    expect(rows().filter((row) => row.includes('has to be kept cold'))).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /Beef mince/ }));
    expect(text(screen.getByRole('dialog'))).toContain('This has to be kept cold.');
    for (const name of ['To the cupboard', 'Freeze', 'Opened'])
      expect(sheet().queryByRole('button', { name })).toBeNull();
    await user.click(sheet().getByRole('button', { name: 'To the fridge' }));
    expect(of(port, 'beef-mince')[0]!.place).toBe('fridge');
    await user.click(screen.getByRole('button', { name: /Beef mince/ }));
    expect(sheet().queryByRole('button', { name: 'To the cupboard' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close' }));
  });

  it('offers to throw away raw meat past its date, and nothing else that keeps it', async () => {
    const port = household();
    await store(port, enter('beef-mince', 400, { gotOn: addDays(TODAY, -5) }));
    const { user } = show(port);
    expect(rows()[0]).toContain('past our estimate, Saturday. Throw it away.');
    await user.click(screen.getByRole('button', { name: /Beef mince/ }));
    expect(sheet().queryByLabelText('How many grams are left?')).toBeNull();
    for (const name of ['Used up', 'Freeze', 'Opened', 'To the cupboard'])
      expect(sheet().queryByRole('button', { name })).toBeNull();
    await user.click(sheet().getByRole('button', { name: 'Threw away' }));
    expect(stock(port)).toEqual([]);
  });
});

describe('the other phone', () => {
  it('moves nothing by itself: its changes wait behind "Show"', async () => {
    const port = createFakePort('week');
    await port.dispatch({ opId: op(), kind: 'saveSettings', patch: {} });
    const s = () => port.getSnapshot();
    const puts = toWrites([enter('gherkins', 360)], [], [], s().ingredients, 'here', FAKE_TODAY) as Write[];
    await port.dispatch({ opId: 'here', kind: 'rows', puts });
    const { user } = show(port, '/stock', FAKE_TODAY);
    const before = text(document.querySelector('h1')!.closest('div'));
    const theirs = toWrites(
      [{ do: 'waste', lotId: s().stock.find((i) => i.ingredientId === 'gherkins')!.id, grams: 360 }],
      s().lots,
      s().moves,
      s().ingredients,
      'there',
      FAKE_TODAY,
    ) as Write[];
    await act(() => port.remote({ opId: 'there', kind: 'rows', puts: theirs }));
    await act(() => new Promise((done) => setTimeout(done)));
    const button = screen.getByRole('button', { name: '1 change · Show' });
    expect(text(document.querySelector('h1')!.closest('div'))).toContain(before.slice(0, 40));
    expect(text()).toContain('Gherkins');
    // A tap on what is gone brings nothing back.
    await user.click(screen.getByRole('button', { name: /Gherkins/ }));
    const field = sheet().getByLabelText(/^How many/);
    await user.clear(field);
    await user.type(field, '2');
    await user.click(sheet().getByRole('button', { name: 'Save amount' }));
    expect(text()).toContain('Already stored.');
    expect(of(port, 'gherkins')).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(button);
    expect(text()).not.toContain('Gherkins');
  });
});

describe('a sheet that the other phone has overtaken', () => {
  /** The sheet of the gherkins is open, and then the other phone does something with it. */
  async function overtaken(theirs: (lotId: string) => StockAction | StockAction[]) {
    const port = createFakePort('week');
    await port.dispatch({ opId: op(), kind: 'saveSettings', patch: {} });
    const s = () => port.getSnapshot();
    const writes = (actions: StockAction | StockAction[], opId: string) =>
      toWrites([actions].flat(), s().lots, s().moves, s().ingredients, opId, FAKE_TODAY) as Write[];
    const puts = writes(enter('gherkins', 500), 'here');
    await port.dispatch({ opId: 'here', kind: 'rows', puts });
    const { user } = show(port, '/stock', FAKE_TODAY);
    await user.click(screen.getByRole('button', { name: /Gherkins/ }));
    const lotId = of(port, 'gherkins')[0]!.id;
    // One call each, as they were made: a later one is worked out on what the earlier one wrote.
    for (const [at, action] of [theirs(lotId)].flat().entries())
      await act(() =>
        port.remote({ opId: `there-${at}`, kind: 'rows', puts: writes(action, `there-${at}`) }),
      );
    await act(() => new Promise((done) => setTimeout(done)));
    return { port, user, field: () => sheet().getByLabelText<HTMLInputElement>('How many grams are left?') };
  }

  it('writes nothing over what was used there', async () => {
    const { port, user } = await overtaken((lotId) => ({ do: 'use', lotId, grams: 400 }));
    // Unchanged: closed, and nothing comes back.
    await user.click(sheet().getByRole('button', { name: 'Save amount' }));
    expect(total(of(port, 'gherkins'))).toBe(100);
  });

  it('asks again before it saves an amount over a newer one', async () => {
    const { port, user, field } = await overtaken((lotId) => ({ do: 'use', lotId, grams: 400 }));
    await user.clear(field());
    await user.type(field(), '450');
    await user.click(sheet().getByRole('button', { name: 'Save amount' }));
    expect(total(of(port, 'gherkins'))).toBe(100);
    expect(text(screen.getByRole('dialog'))).toMatch(/It changed meanwhile: now 100\s?g, fridge/);
    expect(field().value).toBe('100');
    // Seen, and said again: now it is meant.
    await user.clear(field());
    await user.type(field(), '80');
    await user.click(sheet().getByRole('button', { name: 'Save amount' }));
    expect(total(of(port, 'gherkins'))).toBe(80);
  });

  it('does not move back what was moved there', async () => {
    const { port, user } = await overtaken((lotId) => ({ do: 'move', lotId, place: 'freezer' }));
    await user.click(sheet().getByRole('button', { name: 'Opened' }));
    expect(of(port, 'gherkins')[0]).toMatchObject({ place: 'freezer', opened: false });
    expect(text(screen.getByRole('dialog'))).toContain('freezer. Nothing was saved.');
  });

  it.each([
    ['used', (lotId: string): StockAction => ({ do: 'use', lotId, grams: 400 })],
    ['opened', (lotId: string): StockAction => ({ do: 'open', lotId })],
    [
      'thawed',
      (lotId: string): StockAction[] => [
        { do: 'move', lotId, place: 'freezer' },
        { do: 'move', lotId, place: 'fridge' },
      ],
    ],
  ])('moves nothing that was %s there', async (_, theirs) => {
    const { port, user } = await overtaken(theirs);
    await user.click(sheet().getByRole('button', { name: 'To the cupboard' }));
    expect(of(port, 'gherkins')[0]!.place).toBe('fridge');
    expect(text(screen.getByRole('dialog'))).toContain('fridge. Nothing was saved.');
  });

  it('says that a date was saved, also of what is thrown away there meanwhile', async () => {
    const port = household();
    await store(port, enter('passata', 500));
    const lotId = of(port, 'passata')[0]!.id;
    const both: AppPort = {
      ...port,
      dispatch: async (change) => {
        await port.dispatch(change);
        await store(port, { do: 'waste', lotId, grams: 500 });
      },
    };
    const { user } = show(both);
    await user.click(screen.getByRole('button', { name: /Passata/ }));
    await user.click(sheet().getByRole('button', { name: 'Change date' }));
    await user.type(sheet().getByLabelText('Date on the pack'), '2027-01-09');
    await user.click(sheet().getByRole('button', { name: 'Save date' }));
    expect(text()).toContain('Saved: Saturday, 9 January 2027');
    expect(text()).not.toContain('Could not be saved');
  });
});

describe('past its time', () => {
  const mince = ingredients.get('beef-mince')!;
  const frozen = { place: 'freezer', thawed: false } as unknown as StockItem;

  it('loses only taste where it was frozen in time, and never once it was thawed', () => {
    expect(onlyTaste(frozen, 'freezer', mince)).toBe(true);
    // Frozen after its date: the date on the pack still counts.
    expect(onlyTaste(frozen, 'pack', mince)).toBe(false);
    expect(onlyTaste({ ...frozen, thawed: true }, 'freezer', mince)).toBe(false);
  });

  it('is to be thrown away where meat was frozen after its date', async () => {
    const port = household();
    await store(port, enter('beef-mince', 500, { useBy: addDays(TODAY, 1) }));
    const lotId = stock(port)[0]!.id;
    await store(port, { do: 'move', lotId, place: 'freezer' });
    // The date was typed wrong: the pack says one that had passed when it went in.
    await store(port, { do: 'date', lotId, useBy: addDays(TODAY, -3) });
    show(port);
    expect(rows().join()).toContain('Throw it away.');
  });

  it('is named by the thing that ends first', async () => {
    const port = household();
    for (const days of [5, 2, 9]) await store(port, enter('passata', 500, { useBy: addDays(TODAY, days) }));
    expect(firstToEnd(port.getSnapshot(), () => true)!.item.useBy).toBe(addDays(TODAY, 2));
  });
});

describe('the other phone, on the real port', () => {
  it('is waited for also while the app still works out what follows', async () => {
    const memory = openStore(setupOf('week', FAKE_TODAY), FAKE_TODAY);
    // As on a phone, where every write takes a while.
    const edit: typeof memory.edit = async (...args) => {
      await new Promise((done) => setTimeout(done, 30));
      return memory.edit(...args);
    };
    const port = createRealPort({ ...memory, edit }, { today: () => FAKE_TODAY, catalogue: invented });
    // Something of this phone's, so that the list has been worked out once.
    await port.dispatch({ opId: op(), kind: 'saveSettings', patch: {} });
    show(port, '/stock', FAKE_TODAY);
    const before = rows().length;
    // The other phone has used up the chicken, which the week needs: the list follows.
    const gone = of(port, 'chicken')[0]!.id;
    await act(async () => {
      memory.receive([{ table: 'stock_lots', id: gone, patch: { deleted: true } }]);
      await new Promise((done) => setTimeout(done, 300));
    });
    screen.getByRole('button', { name: '1 change · Show' });
    expect(rows()).toHaveLength(before);
  });
});

describe('the same thing changed on both phones, both offline', () => {
  /** What one phone stores, with the stamps of its own clock. */
  const phone = (lots: Lot[], moves: Move[], action: StockAction, opId: string, at: number) =>
    (toWrites([action], lots, moves, ingredients, opId, TODAY) as Write[]).map((write, n) => ({
      ...write,
      stamp: `${at}-${String(n).padStart(3, '0')}`,
    }));
  const merge = (writes: ReturnType<typeof phone>) => {
    const lots = new Map<string, Lot>();
    const moves = new Map<string, Move>();
    for (const { table, id, patch, stamp } of [...writes].sort((a, b) => a.stamp.localeCompare(b.stamp))) {
      if (table === 'stock_lots') lots.set(id, { ...lots.get(id)!, ...patch, id } as Lot);
      else moves.set(id, { ...patch, id, stamp, deleted: false, on: TODAY, device: '' } as Move);
    }
    return { lots: [...lots.values()], moves: [...moves.values()] };
  };

  it('never makes more of it than there was', () => {
    const bought = phone([], [], enter('passata', 500), 'shop', 1);
    const { lots, moves } = merge(bought);
    const lotId = lots[0]!.id;
    const taps: StockAction[] = [
      { do: 'count', lotId, grams: 0, rough: false },
      { do: 'count', lotId, grams: 300, rough: false },
      { do: 'use', lotId, grams: 200 },
      { do: 'waste', lotId, grams: 500 },
      { do: 'open', lotId },
      { do: 'move', lotId, place: 'fridge' },
      { do: 'move', lotId, place: 'freezer' },
      { do: 'split', lotId, grams: 200, place: 'freezer' },
    ];
    for (const here of taps)
      for (const there of taps)
        for (const [first, second] of [
          [2, 3],
          [3, 2],
        ]) {
          const all = merge([
            ...bought,
            ...phone(lots, moves, here, 'here', first!),
            ...phone(lots, moves, there, 'there', second!),
          ]);
          const grams = total(stockItems(all.lots, all.moves, ingredients, TODAY));
          expect(grams, `${JSON.stringify(here)} ${JSON.stringify(there)}`).toBeLessThanOrEqual(500);
        }
  });
});
