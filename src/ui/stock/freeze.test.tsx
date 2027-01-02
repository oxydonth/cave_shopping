// What has to go into the freezer and comes out of it, on the real port and the built-in dishes.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DateStr } from '../../domain/types.ts';
import { isLoose } from '../../logic/packs.ts';
import { freezerSpace } from '../../logic/place.ts';
import { SlotsContext } from '../../app/slot-context.ts';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { BarOutlet } from '../base/BarOutlet.tsx';
import { hideBar } from '../base/index.ts';
import { TAP_MS } from '../base/tapGuard.ts';
import { openStore, setupOf } from '../fake/scenarios.ts';
import '../list/routes.tsx';
import { ingredients } from '../../data/ingredients/index.ts';
import {
  askToFreeze,
  boughtActions,
  canFreeze,
  cookUses,
  judgePackDate,
  toWrites,
} from '../model/inventory.ts';
import { addDays, allocate, itemsForBatch } from '../model/logic.ts';
import { PortProvider, type AppPort, type Snapshot } from '../port.ts';
import { MarkCooked } from '../recipe/MarkCooked.tsx';
import { createRealPort } from '../real/port.ts';
import { weekInput } from '../week/weekInput.ts';
import { YesterdayCard } from '../week/YesterdayCard.tsx';
import { freezeLines, storeLine, type Line, type LineKind } from './freezing.ts';
import stockSlot from './slot.tsx';

/** A Saturday: the week that starts the next day is bought today. */
const SHOPPING: DateStr = '2027-01-02';
const WEEK: DateStr = '2027-01-03';
let ops = 0;
const op = () => `op-${++ops}`;

interface Under {
  port: AppPort;
  /** Set by the test: the day this phone is on. */
  day: DateStr;
}

async function built(seed: number): Promise<Under> {
  let ticks = 0;
  const now = () => Date.parse(`${SHOPPING}T12:00:00Z`) + ticks++;
  const store = openStore(setupOf('noPlan', SHOPPING), SHOPPING, now);
  const under = { day: SHOPPING } as Under;
  under.port = createRealPort(store, { today: () => under.day });
  const s = under.port.getSnapshot();
  const input = weekInput(s, SHOPPING, WEEK, { seed });
  const result = await under.port.build(input, new AbortController().signal);
  const plan = 'plan' in result ? result.plan : result.closest;
  await under.port.dispatch({ opId: op(), kind: 'savePlan', plan, chains: [] });
  return under;
}

const openRows = (s: Snapshot) =>
  s.list.filter((row) => row.source === 'plan' && row.list === 'week' && !row.checked && !row.finished);
const rowNames = (s: Snapshot) => openRows(s).map((r) => `${r.ingredientId} ${r.neededGrams}`);
/** Meat and fish asked for. Other food that does not last the week is bought on a later day. */
const rawRows = (s: Snapshot) =>
  openRows(s).flatMap((r) => (s.ingredients.get(r.ingredientId!)?.rawAnimal ? [r.ingredientId] : []));

async function shop({ port, day }: Under): Promise<void> {
  for (const row of openRows(port.getSnapshot())) {
    await port.dispatch({ opId: op(), kind: 'checkItem', itemId: row.id, packs: row.packs });
  }
  const s = port.getSnapshot();
  const done = s.list.filter((r) => r.checked && !r.finished);
  const items = done.map((r) => ({ id: r.id, chain: r.chain }));
  const actions = boughtActions(done, s.ingredients, day);
  await port.dispatch({ opId: op(), kind: 'finishShopping', items, on: day, actions });
}

const lines = ({ port, day }: Under): Line[] => freezeLines(port.getSnapshot(), day);
const kinds = (under: Under, ...of: LineKind[]) => lines(under).filter((l) => of.includes(l.kind));

async function tap({ port, day }: Under, line: Line): Promise<string> {
  const change = storeLine(port.getSnapshot(), day, line, op());
  if (typeof change === 'string') throw new Error(change);
  await port.dispatch(change);
  return change.opId;
}

/** Every button on the card, until none is left. */
async function tapAll(under: Under): Promise<void> {
  for (let n = 0; n < 20; n++) {
    const [line] = kinds(under, 'past', 'thaw', 'freeze', 'spare');
    if (!line) return;
    await tap(under, line);
    expect(rawRows(under.port.getSnapshot()), `after ${line.kind} ${line.ingredientId}`).toEqual([]);
  }
  throw new Error('The card does not end');
}

/** "Mark as cooked" for the dishes of the day; returns the raw animal food that was not there. */
async function cook({ port, day }: Under): Promise<string[]> {
  const s = port.getSnapshot();
  const plan = s.plans[0]!;
  const lacking: string[] = [];
  for (const batch of plan.batches.filter((b) => b.cookDate === day && !b.cooked)) {
    const now = port.getSnapshot();
    const { stock, recipes, ingredients, lots } = now;
    const batches = cookUses(plan, [batch.id], [], stock, recipes, ingredients, day, { lots });
    for (const item of itemsForBatch(plan, batch.id, s.recipes, s.ingredients)) {
      const ingredient = s.ingredients.get(item.ingredientId)!;
      if (!ingredient.rawAnimal) continue;
      const taken = batches[0]!.uses
        .filter((use) => now.stock.find((i) => i.id === use.lotId)!.ingredientId === item.ingredientId)
        .reduce((sum, use) => sum + use.grams, 0);
      const short = item.grams / ingredient.edibleShare - taken;
      if (short > 1) lacking.push(`${day} ${item.ingredientId} ${Math.round(short)}`);
    }
    const logs = [{ batchId: batch.id, group: '', netGrams: 1000, potId: null, cookedOn: day }];
    await port.dispatch({ opId: op(), kind: 'cookBatch', batches, logs });
  }
  return lacking;
}

const lot = (under: Under, id: string) => under.port.getSnapshot().stock.find((i) => i.id === id);
const lotsOf = (under: Under, ingredientId: string) =>
  under.port.getSnapshot().stock.filter((i) => i.ingredientId === ingredientId);
/** A week in which minced beef is cooked on Thursday: bought on Saturday, it keeps until Sunday. */
const LATE_MINCE = 14;

const SEEDS = Array.from({ length: 16 }, (_, n) => n + 1);

afterEach(() => {
  cleanup();
  hideBar();
});

/** Every meal of a dish with minced beef after today is eaten out. */
async function dropMince({ port, day }: Under): Promise<void> {
  const s = port.getSnapshot();
  const plan = s.plans[0]!;
  const mince = new Set(
    plan.batches
      .filter((b) => b.cookDate > day)
      .filter((b) =>
        itemsForBatch(plan, b.id, s.recipes, s.ingredients).some((i) => i.ingredientId === 'beef-mince'),
      )
      .map((b) => b.id),
  );
  const meals = plan.meals.map((m) =>
    mince.has(m.batchId!)
      ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' as const }
      : m,
  );
  const batches = plan.batches.filter((b) => !mince.has(b.id));
  const guests = plan.guests.filter((g) => !mince.has(g.batchId));
  const next = { ...plan, meals, batches, guests };
  await port.dispatch({ opId: op(), kind: 'savePlan', plan: next, chains: [] });
}

describe('after "Done shopping"', () => {
  it('asks for nothing that was just bought, also what has to be frozen', async () => {
    for (const seed of SEEDS) {
      const under = await built(seed);
      await shop(under);
      expect(rowNames(under.port.getSnapshot()), `seed ${seed}`).toEqual([]);
    }
  }, 60_000);
});

describe('the freezer card', () => {
  it('keeps the whole week served without buying again, tapped every day', async () => {
    let frozen = 0;
    let thawed = 0;
    for (const seed of SEEDS) {
      const under = await built(seed);
      await shop(under);
      // Saturday is the next shopping day.
      for (let day = SHOPPING; day < '2027-01-09'; day = addDays(day, 1)) {
        under.day = day;
        expect(rawRows(under.port.getSnapshot()), `seed ${seed} ${day}`).toEqual([]);
        frozen += kinds(under, 'freeze').length;
        thawed += kinds(under, 'thaw').length;
        await tapAll(under);
        expect(await cook(under), `seed ${seed}`).toEqual([]);
      }
    }
    expect(frozen).toBeGreaterThan(5);
    expect(thawed).toBeGreaterThan(3);
  }, 120_000);

  it('divides a pack, stores only what is cooked later and can be undone', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    const before = under.port.getSnapshot().stock;
    const line = kinds(under, 'freeze').find((l) => l.ingredientId === 'beef-mince')!;
    expect(line.day).toBe('2027-01-07');
    const opId = await tap(under, line);
    const after = lotsOf(under, 'beef-mince');
    const inFreezer = after.filter((i) => i.place === 'freezer');
    expect(inFreezer.reduce((sum, i) => sum + i.grams, 0)).toBeCloseTo(line.grams, 3);
    const all = (stock: typeof before) =>
      stock.filter((i) => i.ingredientId === 'beef-mince').reduce((sum, i) => sum + i.grams, 0);
    expect(all(after)).toBeCloseTo(all(before), 3);
    // Frozen today, and good as long as the ingredient data says for the freezer.
    const mince = under.port.getSnapshot().ingredients.get('beef-mince')!;
    expect(inFreezer[0]!.useBy! > '2027-02-01').toBe(mince.keepsDays.frozen! > 26);
    expect(kinds(under, 'freeze').map((l) => l.ingredientId)).not.toContain('beef-mince');
    expect(rowNames(under.port.getSnapshot())).toEqual([]);

    await under.port.dispatch({ opId: op(), kind: 'undo', of: opId });
    expect(under.port.getSnapshot().stock).toEqual(before);
    // And again, after it was taken back.
    await tap(
      under,
      kinds(under, 'freeze').find((l) => l.ingredientId === 'beef-mince')!,
    );
    expect(lotsOf(under, 'beef-mince').filter((i) => i.place === 'freezer')).not.toHaveLength(0);
    expect(rowNames(under.port.getSnapshot())).toEqual([]);
  });

  it('assumes nothing: untapped food stays in the fridge and is needed again when its time is over', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    const [first] = kinds(under, 'freeze').filter((l) => l.ingredientId === 'beef-mince');
    expect(first!.lastDay).toBeUndefined();
    // Its last day.
    under.day = '2027-01-03';
    const [last] = kinds(under, 'freeze').filter((l) => l.ingredientId === 'beef-mince');
    expect(last!.lastDay).toBe(true);
    expect(rowNames(under.port.getSnapshot())).toEqual([]);
    // The day after: nothing may be frozen any more, it is thrown away and bought again.
    under.day = '2027-01-04';
    await under.port.dispatch({ opId: op(), kind: 'savePot', id: 'pot', patch: { name: 'Pan' } });
    const of = lines(under).filter((l) => l.ingredientId === 'beef-mince');
    expect(of.map((l) => l.kind)).toEqual(['past']);
    expect(of.flatMap((l) => l.parts).every((p) => lot(under, p.lotId)!.place === 'fridge')).toBe(true);
    expect(rowNames(under.port.getSnapshot()).join()).toContain('beef-mince');
    await tap(under, of[0]!);
    expect(lotsOf(under, 'beef-mince')).toEqual([]);
  });

  it('asks to thaw the day before, and never to freeze what was thawed', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    const line = kinds(under, 'freeze').find((l) => l.ingredientId === 'beef-mince')!;
    await tap(under, line);
    const cooked = line.day!;
    for (let day = SHOPPING; day < cooked; day = addDays(day, 1)) {
      under.day = day;
      const thaw = kinds(under, 'thaw').filter((l) => l.ingredientId === 'beef-mince');
      expect(thaw.length, day).toBe(day === addDays(cooked, -1) ? 1 : 0);
      if (thaw.length) await tap(under, thaw[0]!);
    }
    const [out] = lotsOf(under, 'beef-mince').filter((i) => i.thawed);
    expect(out!.place).toBe('fridge');
    expect(out!.useBy).toBe(cooked);
    under.day = cooked;
    expect(kinds(under, 'freeze', 'spare', 'thaw').map((l) => l.ingredientId)).not.toContain('beef-mince');
    const s = under.port.getSnapshot();
    const ingredient = s.ingredients.get('beef-mince')!;
    expect(canFreeze(out!, ingredient, cooked)).toBe('thawed');
    const action = { do: 'move' as const, lotId: out!.id, place: 'freezer' as const };
    const writes = toWrites([action], s.lots, s.moves, s.ingredients, op(), cooked);
    expect(writes).toEqual({ refused: 'thawed', lotId: out!.id });
    // Not cooked: past its date the next day, thrown away and needed no more.
    under.day = addDays(cooked, 1);
    expect(kinds(under, 'past').map((l) => l.ingredientId)).toContain('beef-mince');
  });

  it('keeps the rest of a pack that was cooked from only as an opened one, or thawed', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    await tap(
      under,
      kinds(under, 'freeze').find((l) => l.ingredientId === 'beef-mince')!,
    );
    const before = under.port.getSnapshot().stock;
    under.day = WEEK;
    await cook(under);
    const started = under.port
      .getSnapshot()
      .stock.filter((i) => i.grams < before.find((was) => was.id === i.id)!.grams);
    expect(started.length).toBeGreaterThan(0);
    const { ingredients } = under.port.getSnapshot();
    // Loose food has no pack to open.
    const packed = started.filter((i) => !isLoose(ingredients.get(i.ingredientId)!));
    expect(packed.map((i) => i.ingredientId)).toContain('chicken-breast');
    for (const item of packed) expect(item.opened, item.ingredientId).toBe(true);
    // A frozen portion that is cooked from without a tap: the rest is thawed and in the fridge.
    const [frozen] = lotsOf(under, 'beef-mince').filter((i) => i.place === 'freezer');
    const uses = [{ lotId: frozen!.id, grams: 10, opens: true }];
    const s = under.port.getSnapshot();
    const cooked = [{ do: 'cook' as const, batchId: 'other', uses }];
    const puts = toWrites(cooked, s.lots, s.moves, s.ingredients, op(), WEEK);
    if ('refused' in puts) throw new Error(puts.refused);
    await under.port.dispatch({ opId: op(), kind: 'rows', puts });
    expect(lot(under, frozen!.id)).toMatchObject({ place: 'fridge', thawed: true });
  });

  it('refuses to freeze what was thawed, is too old or of unknown age', async () => {
    const under = await built(LATE_MINCE);
    const mince = under.port.getSnapshot().ingredients.get('beef-mince')!;
    expect(canFreeze({ useBy: '2027-01-03' }, mince, '2027-01-03')).toBe(true);
    expect(canFreeze({ useBy: '2027-01-03' }, mince, '2027-01-04')).toBe('pastDate');
    expect(canFreeze({ useBy: null }, mince, '2027-01-04')).toBe('dateNeeded');
    expect(canFreeze({ useBy: '2027-01-09', thawed: true }, mince, '2027-01-04')).toBe('thawed');
  });

  it('freezes no more than the freezer takes', async () => {
    for (const freezerGrams of [0, 200]) {
      const under = await built(LATE_MINCE);
      await shop(under);
      await under.port.dispatch({ opId: op(), kind: 'saveSettings', patch: { freezerGrams } });
      const s = under.port.getSnapshot();
      const space = (l: Line) => freezerSpace(s.ingredients.get(l.ingredientId)!, l.grams);
      const sum = kinds(under, 'freeze', 'spare').reduce((a, l) => a + space(l), 0);
      expect(sum).toBeLessThanOrEqual(freezerGrams + 1);
      expect(kinds(under, 'noRoom').length).toBeGreaterThan(0);
      for (let [line] = kinds(under, 'freeze', 'spare'); line; [line] = kinds(under, 'freeze', 'spare')) {
        await tap(under, line);
      }
      const frozen = under.port
        .getSnapshot()
        .stock.filter(
          (i) => i.place === 'freezer' && !s.ingredients.get(i.ingredientId)!.aisle.includes('frozen'),
        )
        .reduce((a, i) => a + freezerSpace(s.ingredients.get(i.ingredientId)!, i.grams), 0);
      expect(frozen).toBeLessThanOrEqual(freezerGrams + 1);
    }
  });

  it('says nothing about a dish that is dropped, and stores nothing for it', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    const line = kinds(under, 'freeze').find((l) => l.ingredientId === 'beef-mince')!;
    await dropMince(under);
    expect(storeLine(under.port.getSnapshot(), under.day, line, op())).toBe('gone');
    expect(rowNames(under.port.getSnapshot())).toEqual([]);
  });

  it('says on its last day to use or freeze what no dish takes any more', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    await dropMince(under);
    under.day = '2027-01-03';
    const of = () => lines(under).filter((l) => l.ingredientId === 'beef-mince');
    expect(of().map((l) => l.kind)).toEqual(['spare']);
    await under.port.dispatch({ opId: op(), kind: 'saveSettings', patch: { freezerGrams: 0 } });
    expect(of().map((l) => l.kind)).toEqual(['useToday']);
  });
});

describe('what a meal out says to freeze today', () => {
  const ask = async (under: Under, opId: string) => {
    const [mince] = lotsOf(under, 'beef-mince');
    const { lots } = under.port.getSnapshot();
    const puts = askToFreeze([{ stockId: mince!.id, grams: mince!.grams }], lots, opId);
    await under.port.dispatch({ opId, kind: 'rows', puts });
    return mince!;
  };

  it('has its button at once, although the meat still keeps until tomorrow', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    await dropMince(under);
    expect(kinds(under, 'spare', 'useToday')).toEqual([]);
    const mince = await ask(under, 'out');
    // The other phone answers the same meal out: asked once.
    await ask(under, 'out-too');
    expect(mince.useBy! > under.day).toBe(true);
    const [line] = kinds(under, 'spare');
    expect(line).toMatchObject({ ingredientId: 'beef-mince', grams: mince.grams });
    expect(line!.lastDay).toBeUndefined();
    const opId = await tap(under, line!);
    expect(lotsOf(under, 'beef-mince').map((i) => i.place)).toEqual(['freezer']);
    expect(kinds(under, 'spare')).toEqual([]);
    await under.port.dispatch({ opId: op(), kind: 'undo', of: opId });
    expect(kinds(under, 'spare')).toHaveLength(1);
    // With the meal out undone, nothing is asked any more.
    await under.port.dispatch({ opId: op(), kind: 'undo', of: 'out' });
    await under.port.dispatch({ opId: op(), kind: 'undo', of: 'out-too' });
    expect(kinds(under, 'spare')).toEqual([]);
  });

  it('asks for no more than was asked and is not in the freezer yet', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    await dropMince(under);
    const [mince] = lotsOf(under, 'beef-mince');
    const { lots } = under.port.getSnapshot();
    const puts = askToFreeze([{ stockId: mince!.id, grams: 100 }], lots, 'out');
    await under.port.dispatch({ opId: 'out', kind: 'rows', puts });
    const [line] = kinds(under, 'spare');
    expect(line!.grams).toBe(100);
    await tap(under, line!);
    // The rest of the pack stays in the fridge, and nothing is said about it today.
    expect(lotsOf(under, 'beef-mince')).toHaveLength(2);
    expect(kinds(under, 'spare')).toEqual([]);
  });
});

describe('the card on the screen', () => {
  it('stands on the week and above the list, one tap stores it and Undo takes it back', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    const user = userEvent.setup();
    const props = { weekStart: WEEK };
    const show = (today: DateStr) =>
      render(
        <SlotsContext value={[stockSlot]}>
          <PortProvider port={under.port} today={today}>
            <SlotPanels place="WeekCard" props={props} />
            <SlotPanels place="ListHeader" props={props} />
            <BarOutlet />
          </PortProvider>
        </SlotsContext>,
      );
    show(SHOPPING);
    // Words put into a text are set apart for right-to-left reading.
    const text = /^Freeze today: .beef mince, up to 20\s% fat, [\d,.]+\sg., for .Thursday.$/;
    expect(screen.getAllByText(text)).toHaveLength(2);
    const was = under.port.getSnapshot().stock;
    const button = screen.getAllByRole('button', { name: 'Frozen', description: text })[0]!;
    await user.click(button);
    expect(screen.queryByText(text)).toBeNull();
    screen.getByText('Stored as frozen.');
    expect(under.port.getSnapshot().stock).not.toEqual(was);
    await act(() => user.click(screen.getByRole('button', { name: 'Undo' })));
    expect(under.port.getSnapshot().stock).toEqual(was);
    expect(screen.getAllByText(text)).toHaveLength(2);
    // The next day it stands on the week only: the list is for shopping.
    cleanup();
    show(WEEK);
    expect(screen.getAllByText(/^Use or freeze today: .beef mince.*for .Thursday/)).toHaveLength(1);
  });
});

const grams = (items: { grams: number }[]) => items.reduce((sum, i) => sum + i.grams, 0);

/** Writes of the stock screens that WP11 builds, as one step. */
async function act1({ port, day }: Under, ...actions: Parameters<typeof toWrites>[0]): Promise<void> {
  const s = port.getSnapshot();
  const puts = toWrites(actions, s.lots, s.moves, s.ingredients, op(), day);
  if ('refused' in puts) throw new Error(puts.refused);
  await port.dispatch({ opId: op(), kind: 'rows', puts });
}

describe('a dish of a past day that is marked only now', () => {
  /** A week with minced beef cooked on Sunday from the fridge, and later from a frozen portion. */
  const TWICE = 2;

  it.each(['its page', 'yesterday'] as const)('takes what was there that day, on %s', async (how) => {
    const under = await built(TWICE);
    await shop(under);
    await tapAll(under);
    const mince = () => lotsOf(under, 'beef-mince');
    const frozen = mince().filter((i) => i.place === 'freezer');
    const fresh = grams(mince().filter((i) => i.place === 'fridge'));
    expect(frozen.length).toBeGreaterThan(0);
    // Sunday's dishes, marked when the meat in the fridge is past its date.
    under.day = '2027-01-05';
    const plan = under.port.getSnapshot().plans[0]!;
    const batch = plan.batches.find(
      (b) =>
        b.cookDate === WEEK &&
        itemsForBatch(
          plan,
          b.id,
          under.port.getSnapshot().recipes,
          under.port.getSnapshot().ingredients,
        ).some((i) => i.ingredientId === 'beef-mince'),
    )!;
    render(
      <MemoryRouter>
        <PortProvider port={under.port} today={under.day}>
          {how === 'yesterday' ? <YesterdayCard onStore={() => {}} /> : <MarkCooked batchId={batch.id} />}
        </PortProvider>
      </MemoryRouter>,
    );
    const button = screen.getByRole('button', { name: how === 'yesterday' ? /^Yes/ : /cooked/i });
    await userEvent.setup().click(button);
    expect(under.port.getSnapshot().cookLogs.find((l) => l.batchId === batch.id)?.cookedOn).toBe(WEEK);
    expect(mince().filter((i) => i.place === 'freezer')).toEqual(frozen);
    expect(grams(mince().filter((i) => i.place === 'fridge'))).toBeLessThan(fresh - 1);
    // Opened or thawed on the day it was cooked, not today.
    const s = under.port.getSnapshot();
    const yesterday = '2027-01-04';
    expect(s.lots.flatMap((l) => (l.openedOn && l.openedOn > yesterday ? [l.id] : []))).toEqual([]);
  });
});

describe('never more time than before', () => {
  const mince = (under: Under) => lotsOf(under, 'beef-mince')[0]!;
  const freeze = (under: Under) => act1(under, { do: 'move', lotId: mince(under).id, place: 'freezer' });
  const thaw = (under: Under) => act1(under, { do: 'move', lotId: mince(under).id, place: 'fridge' });

  it('gives no day for freezing and thawing on one day, as it never froze', async () => {
    for (const day of [SHOPPING, WEEK]) {
      const under = await built(LATE_MINCE);
      await shop(under);
      expect(mince(under).useBy).toBe(WEEK);
      under.day = day;
      await freeze(under);
      await thaw(under);
      expect(mince(under)).toMatchObject({ useBy: WEEK, thawed: true });
    }
    // Over night it did freeze: a day in the fridge from then on.
    const under = await built(LATE_MINCE);
    await shop(under);
    await freeze(under);
    under.day = '2027-01-05';
    await thaw(under);
    expect(mince(under).useBy).toBe('2027-01-06');
  });

  it('counts from the day a row was ticked, not from "Done shopping"', async () => {
    const under = await built(LATE_MINCE);
    const row = openRows(under.port.getSnapshot()).find((r) => r.ingredientId === 'beef-mince')!;
    await under.port.dispatch({ opId: op(), kind: 'checkItem', itemId: row.id, packs: row.packs });
    // Another amount the next day keeps the day.
    under.day = WEEK;
    const packs = row.packs.map((p) => ({ ...p, count: p.count + 1 }));
    await under.port.dispatch({ opId: op(), kind: 'checkItem', itemId: row.id, packs });
    await shop(under);
    const bought = under.port.getSnapshot().lots.filter((l) => l.ingredientId === 'beef-mince');
    expect(bought.length).toBeGreaterThan(1);
    expect(bought.map((l) => l.gotOn)).toEqual(bought.map(() => SHOPPING));
    expect(mince(under).useBy).toBe(WEEK);
  });

  it('opening never adds to the closed date', async () => {
    // Stewing beef: bought on Saturday, closed until Tuesday, opened for two days.
    for (const [opened, useBy] of [
      [SHOPPING, '2027-01-04'],
      ['2027-01-05', '2027-01-05'],
    ] as const) {
      const under = await built(LATE_MINCE);
      await act1(under, {
        do: 'enter',
        ingredientId: 'beef-stewing',
        grams: 500,
        packGrams: 500,
        rough: false,
        opened: false,
        place: 'fridge',
        origin: 'bought',
        ref: 'row',
      });
      under.day = opened;
      const [lotNow] = lotsOf(under, 'beef-stewing');
      await act1(under, { do: 'cook', batchId: 'b', uses: [{ lotId: lotNow!.id, grams: 10, opens: true }] });
      expect(lotsOf(under, 'beef-stewing')[0]).toMatchObject({ opened: true, useBy });
    }
  });

  it('opens both parts of a pack that is divided, and freezes just the part asked for', async () => {
    const under = await built(LATE_MINCE);
    await act1(under, {
      do: 'enter',
      ingredientId: 'beef-stewing',
      grams: 500,
      packGrams: 500,
      rough: false,
      opened: false,
      place: 'fridge',
      origin: 'bought',
      ref: 'row',
    });
    const [pack] = lotsOf(under, 'beef-stewing');
    await act1(under, { do: 'split', lotId: pack!.id, grams: 180, place: 'freezer' });
    const parts = lotsOf(under, 'beef-stewing');
    expect(parts.find((i) => i.place === 'freezer')!.grams).toBe(180);
    const rest = parts.find((i) => i.place === 'fridge')!;
    expect(rest).toMatchObject({ grams: 320, opened: true, useBy: '2027-01-04' });
  });

  it('gives each dish a portion of its own, of just its amount', async () => {
    let two = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const under = await built(seed);
      await shop(under);
      const s = under.port.getSnapshot();
      const wanted = allocate(s.plans[0]!, s.stock, s.recipes, s.ingredients, SHOPPING, {}).uses.filter(
        (u) => u.freeze,
      );
      for (const line of kinds(under, 'freeze')) {
        const dishes = wanted.filter((u) => u.ingredientId === line.ingredientId);
        if (dishes.length > 1) two++;
        await tap(under, line);
        // A portion that was divided off says for which dish, for the other phone.
        const refs = under.port.getSnapshot().lots.filter((l) => l.origin === 'split');
        for (const part of line.parts) {
          const [, , dish] = refs.find((l) => l.fromLot === part.lotId)?.ref.split('|') ?? [];
          if (dish !== undefined)
            expect(
              line.parts.map((p) => p.for),
              `seed ${seed}`,
            ).toContain(dish);
        }
        const left = lotsOf(under, line.ingredientId).filter((i) => i.place === 'freezer');
        for (const dish of dishes) {
          const at = left.findIndex((i) => Math.abs(i.grams - dish.grams) < 0.5);
          expect(at, `seed ${seed} ${dish.ingredientId} ${dish.grams}`).toBeGreaterThanOrEqual(0);
          left.splice(at, 1);
        }
      }
    }
    expect(two).toBeGreaterThan(3);
  }, 60_000);
});

describe('past its date is our estimate', () => {
  const PAST =
    /Beef mince.*: bought on .Saturday., our estimate says until .Sunday.\. What does the pack say\?$/;
  const show = (under: Under) =>
    render(
      <PortProvider port={under.port} today={under.day}>
        <SlotsContext value={[stockSlot]}>
          <SlotPanels place="WeekCard" props={{ weekStart: WEEK }} />
        </SlotsContext>
        <BarOutlet />
      </PortProvider>,
    );

  it('says so, takes the date on the pack instead, and gives it back with Undo', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    under.day = '2027-01-04';
    show(under);
    const user = userEvent.setup();
    screen.getByText(PAST);
    const was = under.port.getSnapshot().stock;
    const ask = () =>
      user.click(screen.getByRole('button', { name: 'Wrong date', description: /Beef mince/ }));
    const type = async (date: string) => {
      await user.type(screen.getByLabelText('Date on the pack'), date);
      await user.click(screen.getByRole('button', { name: 'Save date' }));
    };
    await ask();
    await type('2027-01-06');
    screen.getByText(/^Saved: .*Wednesday, 6 January 2027/);
    // Only a quiet line is left: until when, and why.
    expect(screen.getByText(/Beef mince/).textContent).toMatch(/, as on the pack$/);
    expect(lotsOf(under, 'beef-mince')[0]!.useBy).toBe('2027-01-06');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(under.port.getSnapshot().stock).toEqual(was);
    // A pack date that has passed as well: now it is no estimate any more.
    await ask();
    await type(WEEK);
    screen.getByText(/Beef mince.*: the date on the pack, .Sunday., has passed\. Throw it away\.$/);
  });

  it('asks once about two packs with the same date, and one answer counts for both', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    const second = {
      ...{ do: 'enter' as const, ingredientId: 'beef-mince', grams: 400, packGrams: 400 },
      ...{ rough: false, opened: false, place: 'fridge' as const, origin: 'bought' as const },
    };
    await act1(under, second);
    under.day = '2027-01-04';
    const packs = lotsOf(under, 'beef-mince');
    expect(packs).toHaveLength(2);
    const grams = packs[0]!.grams + packs[1]!.grams;
    expect(kinds(under, 'past').map((l) => l.grams)).toEqual([grams]);
    show(under);
    screen.getByText(/What do the packs say\? If they differ, give the earlier date\.$/);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Wrong date', description: /Beef mince/ }));
    await user.type(screen.getByLabelText('Date on the pack'), '2027-01-06');
    await user.click(screen.getByRole('button', { name: 'Save date' }));
    expect(lotsOf(under, 'beef-mince').map((i) => i.useBy)).toEqual(['2027-01-06', '2027-01-06']);
    expect(screen.getByText(/Beef mince/).textContent).toMatch(/, as on the pack$/);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(lotsOf(under, 'beef-mince').map((i) => i.useBy)).toEqual(packs.map((i) => i.useBy));
    // "Threw away" takes both.
    await tap(under, kinds(under, 'past')[0]!);
    expect(lotsOf(under, 'beef-mince')).toEqual([]);
  });

  it('is not asked where the date on the pack cannot count', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    const [lot] = lotsOf(under, 'beef-mince');
    await act1(under, { do: 'cook', batchId: 'b', uses: [{ lotId: lot!.id, grams: 10, opens: true }] });
    under.day = '2027-01-04';
    show(under);
    expect(screen.queryByText(PAST)).toBeNull();
    screen.getByText(
      /Beef mince.*: opened on .Saturday., our estimate says until .Sunday.\. Throw it away\.$/,
    );
    expect(screen.queryByRole('button', { name: 'Wrong date', description: /Beef mince/ })).toBeNull();
  });
});

describe('the date on the pack', () => {
  it('counts for all that was divided from it', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    await tap(
      under,
      kinds(under, 'freeze').find((l) => l.ingredientId === 'beef-mince')!,
    );
    const part = under.port
      .getSnapshot()
      .lots.find((l) => l.origin === 'split' && l.ingredientId === 'beef-mince')!;
    await act1(under, { do: 'date', lotId: part.id, useBy: '2027-01-06' });
    const rest = lotsOf(under, 'beef-mince').find((i) => i.place === 'fridge')!;
    expect(rest.id).toBe(part.fromLot);
    // Opened when it was divided, so no longer than one day from then.
    expect(rest.useBy).toBe(WEEK);
    await act1(under, { do: 'date', lotId: part.id, useBy: SHOPPING });
    expect(lotsOf(under, 'beef-mince').find((i) => i.place === 'fridge')!.useBy).toBe(SHOPPING);
  });
});

describe('a date typed from a pack', () => {
  const ask = () =>
    userEvent
      .setup()
      .click(screen.getByRole('button', { name: /^(Wrong|Change) date$/, description: /mince/i }));
  const type = async (date: string) => {
    const user = userEvent.setup();
    const field = screen.getByLabelText('Date on the pack');
    await user.clear(field);
    await user.type(field, date);
    await user.click(screen.getByRole('button', { name: 'Save date' }));
  };
  const card = (under: Under, place: 'WeekCard' | 'ListHeader' = 'WeekCard') =>
    render(
      <PortProvider port={under.port} today={under.day}>
        <SlotsContext value={[stockSlot]}>
          <SlotPanels place={place} props={{ weekStart: WEEK }} />
        </SlotsContext>
        <BarOutlet />
      </PortProvider>,
    );
  /** Minced beef on the day after its estimate says it was good. */
  const pastMince = async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    under.day = '2027-01-04';
    return under;
  };
  const mince = (under: Under) => lotsOf(under, 'beef-mince')[0]!;

  it('is not taken where the food cannot keep that long', async () => {
    const under = await pastMince();
    card(under);
    const was = under.port.getSnapshot().stock;
    await ask();
    await type('2028-01-05');
    expect(screen.getByRole('alert').textContent).toMatch(
      /^That cannot be right: .Wednesday, 5 January 2028. is 368 days after you bought it\./,
    );
    expect(screen.getByRole('button', { name: 'Save date' })).toHaveProperty('disabled', true);
    expect(under.port.getSnapshot().stock).toEqual(was);
    // Another date can be typed.
    await type('2027-01-06');
    expect(mince(under).useBy).toBe('2027-01-06');
    const s = under.port.getSnapshot();
    const date = { do: 'date' as const, lotId: mince(under).id, useBy: '2028-01-05' };
    const writes = toWrites([date], s.lots, s.moves, s.ingredients, op(), under.day);
    expect(writes).toEqual({ refused: 'date', lotId: mince(under).id });
  });

  it('is asked back once where it is unusually late, and can be changed later', async () => {
    const under = await pastMince();
    card(under);
    await ask();
    await type('2027-01-18');
    expect(screen.getByText(/^That is /).textContent).toMatch(
      /^That is 16 days after you bought it\. Does the pack really say .Monday, 18 January 2027.\?$/,
    );
    expect(mince(under).useBy).toBe(WEEK);
    await read();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Yes, save it' }));
    expect(mince(under).useBy).toBe('2027-01-18');
    // No alarm: one quiet line says until when, and why.
    screen.getByText(/^.Beef mince.*: until .Monday, 18 January., as on the pack$/);
    expect(screen.queryByRole('button', { name: 'Threw away', description: /mince/i })).toBeNull();
    await ask();
    await type('2027-01-06');
    expect(mince(under).useBy).toBe('2027-01-06');
    screen.getByText(/^.Beef mince.*: until .Wednesday, 6 January., as on the pack$/);
    // Not above the list, where it would move the rows.
    cleanup();
    card(under, 'ListHeader');
    expect(screen.queryByText(/^.Beef mince.*as on the pack/)).toBeNull();
  });

  it('is asked back where it lies before the purchase', async () => {
    const under = await pastMince();
    card(under);
    await ask();
    await type('2026-12-31');
    screen.getByText(/^That is before you bought it\./);
    expect(mince(under).useBy).toBe(WEEK);
  });

  /** As long as the question takes no answer. */
  const read = () => act(() => new Promise<void>((done) => setTimeout(done, TAP_MS + 100)));

  it('asks nothing that a double Enter or a double tap could answer unread', async () => {
    const under = await pastMince();
    card(under);
    const was = under.port.getSnapshot().stock;
    const user = userEvent.setup();
    await ask();
    const field = screen.getByLabelText('Date on the pack');
    const button = (name: string) => screen.getByRole('button', { name });
    // Enter twice in the field, and again once the question has been there a while.
    await user.type(field, '2027-01-18{Enter}{Enter}');
    const question = screen.getByText(/^That is 16 days/);
    expect(document.activeElement).toBe(question);
    await read();
    await user.type(field, '{Enter}');
    expect(under.port.getSnapshot().stock).toEqual(was);
    // Enter twice and Space on "Save date".
    for (const key of ['{Enter}{Enter}', ' ']) {
      await user.clear(field);
      await user.type(field, '2027-01-19');
      button('Save date').focus();
      await user.keyboard(key);
      expect(document.activeElement).toBe(screen.getByText(/^That is 17 days/));
    }
    // A double tap, and a quick tap on "Yes".
    await user.clear(field);
    await user.type(field, '2027-01-18');
    await user.dblClick(button('Save date'));
    await user.click(button('Yes, save it'));
    expect(under.port.getSnapshot().stock).toEqual(was);
    // By keyboard, after reading it.
    await read();
    screen.getByText(/^That is 16 days/).focus();
    await user.tab();
    expect(document.activeElement).toBe(button('Yes, save it'));
    await user.keyboard('{Enter}');
    expect(mince(under).useBy).toBe('2027-01-18');
  });

  it('counts the time to read from when the question is on the screen', async () => {
    const under = await pastMince();
    card(under);
    await ask();
    let time = performance.now();
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => time);
    const frames: FrameRequestCallback[] = [];
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => frames.push(run));
    const paint = () => {
      for (const run of frames.splice(0)) run(time);
    };
    const tapYes = () => fireEvent.click(screen.getByRole('button', { name: 'Yes, save it' }));
    try {
      fireEvent.change(screen.getByLabelText('Date on the pack'), { target: { value: '2027-01-18' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save date' }));
      // A slow phone draws it seconds later: nothing has been read by then.
      time += 10 * TAP_MS;
      await act(async () => tapYes());
      paint();
      paint();
      // A busy phone gets to a tap late: it counts from when it was made.
      const drawn = time;
      time += 10 * TAP_MS;
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      Object.defineProperty(click, 'timeStamp', { value: drawn + TAP_MS - 1 });
      await act(async () => void fireEvent(screen.getByRole('button', { name: 'Yes, save it' }), click));
      expect(mince(under).useBy).toBe(WEEK);
      time = drawn + TAP_MS - 1;
      await act(async () => tapYes());
      expect(mince(under).useBy).toBe(WEEK);
      time += 1;
      await act(async () => tapYes());
      expect(mince(under).useBy).toBe('2027-01-18');
    } finally {
      clock.mockRestore();
      frame.mockRestore();
    }
  });

  it('keeps its quiet line as long as the date gives more than our estimate from the purchase', async () => {
    const under = await pastMince();
    card(under);
    await ask();
    await type('2027-01-05');
    screen.getByText(/^.Beef mince.*: until .Tuesday, 5 January., as on the pack$/);
  });

  it('is judged by the kind of food, counted from the purchase', () => {
    const judge = (id: string, days: number) =>
      judgePackDate(ingredients.get(id)!, '2027-01-02', addDays('2027-01-02', days));
    for (const [id, ask, refuse] of [
      ['beef-mince', 10, 24],
      ['salmon-fillet', 10, 24],
      ['chicken-breast', 12, 24],
      ['beef-stewing', 21, 90],
      ['kassler', 28, 120],
      ['saithe-frozen', 730, 1095],
    ] as const) {
      expect([judge(id, -1), judge(id, 0), judge(id, ask)], id).toEqual(['early', 'ok', 'ok']);
      expect([judge(id, ask + 1), judge(id, refuse), judge(id, refuse + 1)], id).toEqual([
        'late',
        'late',
        'refused',
      ]);
    }
  });

  it('never gives opened or thawed food more time', async () => {
    const far = '2027-01-09';
    for (const order of ['opened first', 'dated first'] as const) {
      const under = await built(LATE_MINCE);
      await shop(under);
      const open = () => act1(under, { do: 'open', lotId: mince(under).id });
      const date = () => act1(under, { do: 'date', lotId: mince(under).id, useBy: far });
      if (order === 'opened first') await open();
      await date();
      if (order === 'dated first') {
        expect(mince(under).useBy).toBe(far);
        await open();
      }
      expect(mince(under), order).toMatchObject({ opened: true, useBy: WEEK });
      card(under);
      expect(screen.queryByText(/mince.*as on the pack/i)).toBeNull();
      cleanup();
    }
    const under = await built(LATE_MINCE);
    await shop(under);
    await act1(under, { do: 'move', lotId: mince(under).id, place: 'freezer' });
    under.day = '2027-01-05';
    await act1(under, { do: 'move', lotId: mince(under).id, place: 'fridge' });
    await act1(under, { do: 'date', lotId: mince(under).id, useBy: '2027-01-12' });
    expect(mince(under)).toMatchObject({ thawed: true, useBy: '2027-01-06' });
  });
});

describe('what no dish takes', () => {
  it('is one rest, whatever amount a phone makes of it', async () => {
    for (let seed = 1; seed <= 60; seed++) {
      const under = await built(seed);
      await shop(under);
      for (let day = SHOPPING; day < '2027-01-06'; day = addDays(day, 1)) {
        // Room for any amount: the freezer must not cap the rest.
        const now = under.port.getSnapshot();
        const s = { ...now, settings: { ...now.settings, freezerGrams: 1e6, freezerWeek: null } };
        for (const line of freezeLines(s, day).filter((l) => l.kind === 'spare')) {
          const [part] = line.parts;
          // A dish takes a part of the pack as well, so the rest is divided from it.
          if (part!.grams > s.stock.find((i) => i.id === part!.lotId)!.grams - 1) continue;
          const split = (snapshot: Snapshot) => {
            const change = storeLine(snapshot, day, line, op());
            if (typeof change === 'string' || change.kind !== 'rows') throw new Error('No change');
            return change.puts.find((w) => w.table === 'stock_moves' && w.patch['kind'] === 'split')!.patch;
          };
          // Another phone reckons with smaller dishes, so with more of the pack left over.
          const plans = s.plans.map((plan) => ({
            ...plan,
            batches: plan.batches.map((batch) => ({ ...batch, scale: batch.scale * 0.8 })),
          }));
          const [mine, other] = [split(s), split({ ...s, plans })];
          expect(other['grams']).not.toBe(mine['grams']);
          expect(other['ref']).toBe(mine['ref']);
          return;
        }
      }
    }
    throw new Error('No week with a rest');
  });
});

describe('frozen on its last day', () => {
  it('is said to be taken out for tomorrow only once it is then still good', async () => {
    const under = await built(LATE_MINCE);
    await shop(under);
    const [mince] = lotsOf(under, 'beef-mince');
    // The pack gives until the day before the dish.
    await act1(under, { do: 'date', lotId: mince!.id, useBy: '2027-01-06' });
    under.day = '2027-01-06';
    const [line] = kinds(under, 'freeze').filter((l) => l.ingredientId === 'beef-mince');
    expect(line).toMatchObject({ lastDay: true, day: '2027-01-07' });
    await tap(under, line!);
    // Out again today it would only be good until today.
    expect(kinds(under, 'thaw')).toEqual([]);
    expect(rawRows(under.port.getSnapshot())).toEqual([]);

    under.day = '2027-01-07';
    const [out] = kinds(under, 'thaw');
    expect(out).toMatchObject({ ingredientId: 'beef-mince' });
    await tap(under, out!);
    expect(rawRows(under.port.getSnapshot())).toEqual([]);
    expect(await cook(under)).toEqual([]);
  });
});
