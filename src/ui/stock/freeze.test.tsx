// What has to go into the freezer and comes out of it, on the real port and the built-in dishes.
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { DateStr } from '../../domain/types.ts';
import { isLoose } from '../../logic/packs.ts';
import { freezerSpace } from '../../logic/place.ts';
import { SlotsContext } from '../../app/slot-context.ts';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { BarOutlet } from '../base/BarOutlet.tsx';
import { hideBar } from '../base/index.ts';
import { openStore, setupOf } from '../fake/scenarios.ts';
import '../list/routes.tsx';
import { boughtActions, canFreeze, cookUses, toWrites } from '../model/inventory.ts';
import { addDays, itemsForBatch } from '../model/logic.ts';
import { PortProvider, type AppPort, type Snapshot } from '../port.ts';
import { createRealPort } from '../real/port.ts';
import { weekInput } from '../week/weekInput.ts';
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
    const batches = cookUses(plan, [batch.id], [], now.stock, now.recipes, now.ingredients, day);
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
